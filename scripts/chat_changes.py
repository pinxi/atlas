"""Code changes made from the Atlas chat: one Git worktree and disposable stack per task.

The helper calls this after a person asks for it. See design/CHAT_HELPER.md. The agent never runs Git or
Docker itself. Every Git and Docker command here treats the worktree as untrusted input. Nothing pushes.
"""

import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import stat
import subprocess
import threading
import time
import unicodedata

MAIN = "main"
PROJECT = re.compile(r"atlas-chat-t-[0-9]+-[0-9a-f]{8}")
COMMIT = re.compile(r"[0-9a-f]{40}")
FILES, FILE_DIFF = 100, 20_000
BUILT = re.compile(r"(^|/)(node_modules|dist|test-results|__pycache__)/$|(^|/)\.DS_Store$")  # Ignored on purpose.
AREAS = {  # name -> (directory, Compose service, fixed command, what it covers)
    "Web": ("web", "browser", "npm ci --no-audit --no-fund && npm run build",
            "Type-check and build. Browser checks were not run."),
    "API": ("api", "tools", "go vet ./explorer && go test -count=1 ./explorer",
            "Go vet and tests. Tests that need a database were skipped."),
}
STATUS = {"A": "Added", "M": "Changed", "D": "Deleted", "R": "Renamed", "T": "Changed"}
MARKERS = re.compile(rb"^(<{7}|>{7}) ", re.MULTILINE)


class Refused(Exception):
    """The request cannot be done now. The message is shown on the page."""


class Failed(Exception):
    """An action did not complete. The message is kept with the change."""


class Unsafe(Failed):
    """The copy holds something that could make Git or Docker act elsewhere. An agent can remove it."""


def plain(text, limit):
    """The end of some program output, without control or direction characters."""
    text = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", text)
    text = "".join(c for c in text if c in "\n\t" or not unicodedata.category(c).startswith("C"))
    return text.strip()[-limit:]


def run_program(command, env, stop=None, timeout=600, cwd=None):
    """Run to the end, or end its process group on stop or timeout. Returns (code, output)."""
    with subprocess.Popen(command, env=env, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, start_new_session=True) as process:
        output = bytearray()

        def read():
            while chunk := process.stdout.read1(65536):
                output.extend(chunk)
                del output[:-200_000]

        reader = threading.Thread(target=read, daemon=True)
        reader.start()
        deadline = time.monotonic() + timeout
        why = ""
        while process.poll() is None and not why:
            why = "Stopped" if stop and stop.is_set() else "Timed out" if time.monotonic() > deadline else ""
            time.sleep(0.05)
        if why:
            for number, wait in ((signal.SIGTERM, 5), (signal.SIGKILL, 5)):
                with contextlib.suppress(OSError):
                    os.killpg(process.pid, number)
                with contextlib.suppress(subprocess.TimeoutExpired):
                    process.wait(wait)
                    break
        reader.join(5)
        text = output.decode(errors="replace")
        return (1, f"{text}\n{why}") if why else (process.returncode, text)


class Change:
    """One change. Its folder holds change.json, the worktree in code/, and tmp/."""

    def __init__(self, folder, repo, env, data=None):
        self.folder, self.repo, self.env = folder, repo, env
        self.code, self.tmp = folder / "code", folder / "tmp"
        self.data = data or json.loads((folder / "change.json").read_text())
        self.shown = {}  # (base, tip) -> files, so polling does not repeat the diff

    def save(self, **fields):
        self.data.update(fields)
        fresh = self.folder / "change.new"
        fresh.write_text(json.dumps(self.data))
        os.replace(fresh, self.folder / "change.json")

    # --- Git. The Git directory is named explicitly, so the worktree's .git file is never trusted.

    def git(self, *args, check=True, tree=True):
        if tree:
            self.inspect()
        where = ["--git-dir", self.data["gitDir"], "--work-tree", str(self.code)] if tree else [
            "--git-dir", str(self.repo.common)]
        return self.repo.run(where, args, self.code if tree else self.repo.root, check)

    def pointer(self, present):
        """The worktree's .git file. It is away while an agent runs, because the CLI follows it to every
        worktree and adds rules for each, until no command can start. Nothing here reads it."""
        path = self.code / ".git"
        if not self.code.is_dir():
            return
        if path.is_dir() and not path.is_symlink():
            shutil.rmtree(path)
        else:
            path.unlink(missing_ok=True)
        if present:
            path.write_text(f"gitdir: {self.data['gitDir']}\n")

    def inspect(self):
        """Refuse anything that could make Git or Docker act outside this folder."""
        if self.code.is_symlink() or not self.code.is_dir():
            raise Failed("The separate copy is missing. Reject this change, then start again")
        root = self.code.resolve()
        for here, folders, names in os.walk(self.code):
            top = Path(here) == self.code
            for name in (*folders, *names):
                path = os.path.join(here, name)
                if name.casefold() == ".git" and not top:
                    raise Unsafe(f"Unexpected Git repository inside the copy: {os.path.relpath(path, root)}")
                if os.path.islink(path) and not Path(path).resolve().is_relative_to(root):
                    raise Unsafe(f"A link leaves the copy: {os.path.relpath(path, root)}")
        for name in (area[0] for area in AREAS.values()):  # Mounted into containers.
            with contextlib.suppress(FileNotFoundError):
                if not stat.S_ISDIR(os.lstat(self.code / name).st_mode):
                    raise Unsafe(f"{name} is not a folder")

    @property
    def branch(self):
        return self.data["branch"]

    def tip(self):
        return self.git("rev-parse", "--verify", f"refs/heads/{self.branch}^{{commit}}", tree=False)

    def behind(self):
        return int(self.git("rev-list", "--count", f"refs/heads/{self.branch}..refs/heads/{MAIN}", tree=False))

    def dirty(self):
        return self.pending()[0]

    def pending(self):
        """Whether edits are not saved, and the files Git ignores, which no commit will hold."""
        entries = self.git("status", "--porcelain", "-z", "--untracked-files=all", "--ignored=matching").split("\0")
        ignored = [e[3:] for e in entries if e.startswith("!! ")]
        return (any(e and not e.startswith("!! ") for e in entries),
                [name for name in ignored if not BUILT.search(name)])

    def merging(self):
        return (Path(self.data["gitDir"]) / "MERGE_HEAD").exists()

    def unresolved(self):
        """Files in a merge that still hold conflict markers."""
        names = self.git("diff", "--name-only", "--diff-filter=U", "-z").split("\0")
        found = []
        for name in filter(None, names):
            with contextlib.suppress(OSError):
                if MARKERS.search((self.code / name).read_bytes()):
                    found.append(name)
        return found

    def commit(self, summary, force=False):
        """Save every edit on the branch. A merge with conflict markers left stays open."""
        if self.merging() and self.unresolved() and not force:
            return False
        self.git("add", "-A")
        if self.merging() or self.git("diff", "--cached", "--name-only"):
            subject = f"{self.data['task']}: {self.data['title']}"
            self.git("commit", "-q", "--no-verify", "-m", subject if len(subject) <= 100 else subject[:97] + "...",
                     "-m", plain(summary, 2000) or "Partial work", "-m",
                     "Co-Authored-By: Claude <noreply@anthropic.com>")
        return True

    def merge_main(self, keep):
        """Bring in newer main. With keep, conflicts stay in the files for the agent. Returns them."""
        if not self.behind():
            return []
        code, _ = self.git("merge", "--no-ff", "--no-edit", f"refs/heads/{MAIN}", check=False)
        if not code:
            return []
        names = list(filter(None, self.git("diff", "--name-only", "--diff-filter=U", "-z").split("\0")))
        if not self.merging():
            raise Failed("Newer main could not be brought in")
        if not keep:
            self.git("merge", "--abort")
        return names

    def files(self):
        """What this change does to main, one entry per file."""
        tip = self.tip()
        base = self.git("merge-base", f"refs/heads/{MAIN}", tip, tree=False)
        if (base, tip) in self.shown:
            return self.shown[base, tip]
        safe = ("--no-ext-diff", "--no-textconv", "-M")
        fields = iter(self.git("diff", *safe, "--name-status", "-z", base, tip, tree=False).split("\0"))
        found = []
        for status in fields:
            if status:
                old = next(fields)
                found.append((status[0], old, next(fields) if status[0] in "RC" else old))
        shown = []
        for status, old, path in found[:FILES]:
            pathspec = ("--", *(f":(top,literal){name}" for name in dict.fromkeys((old, path))))
            diff = self.git("diff", *safe, base, tip, *pathspec, tree=False)
            lines = diff.split("\n")
            body = lines[next((i for i, line in enumerate(lines) if line.startswith("@@")), len(lines)):]
            shown.append({"path": path, "status": STATUS.get(status, "Changed"),
                          "added": sum(line.startswith("+") for line in body),
                          "removed": sum(line.startswith("-") for line in body),
                          "diff": diff[:FILE_DIFF], "cut": len(diff) > FILE_DIFF})
        self.shown = {(base, tip): (shown, len(found) - len(shown), [path for _, old, path in found]
                                    + [old for _, old, path in found if old != path])}
        return self.shown[base, tip]

    # --- Docker. The Compose file comes from main, never from the change.

    def compose(self, *args, stop=None, timeout=600, remove=False):
        if not remove:  # Removing reads nothing from the copy, so it works whatever the copy holds.
            self.inspect()
        project = self.data["project"]
        if not PROJECT.fullmatch(project):
            raise Failed("Unexpected stack name")
        definition = self.folder / "compose.yaml"
        definition.write_text(self.git("show", f"{self.data['base']}:compose.yaml", tree=False) + "\n")
        env = {**self.env, "PORT": "0", "OTEL_SDK_DISABLED": "true"}
        return run_program(["docker", "compose", "-p", project, "--project-directory",
                            str(self.repo.root if remove else self.code), "--env-file",
                            "/dev/null", "-f", str(definition), *args], env, stop, timeout, self.folder)

    def check(self, names=(), stop=None):
        """Run the fixed checks for the changed areas, or the named ones."""
        found = []
        for name, (folder, service, command, covers) in AREAS.items():
            if names and name not in names:
                continue
            if not names and not any(p.startswith(folder + "/") for p in self.files()[2]):
                continue
            if stop and stop.is_set():
                found.append({"name": name, "status": "Not run", "detail": "Stopped"})
                continue
            code, output = self.compose("run", "--rm", "-T", "--no-deps", service, "sh", "-ec", command,
                                        stop=stop, timeout=900)
            stopped = bool(code and stop and stop.is_set())
            found.append({"name": name, "status": "Not run" if stopped else "Failed" if code else "Passed",
                          "detail": "Stopped" if stopped else plain(output, 3000) if code else covers})
        return found

    def end_checks(self):
        """Remove check containers a stopped run left. The preview stays."""
        code, found = run_program(["docker", "ps", "-aq", "--filter",
                                   f"label=com.docker.compose.project={self.data['project']}", "--filter",
                                   "label=com.docker.compose.oneoff=True"], self.env, timeout=30)
        if not code and found.split():
            run_program(["docker", "rm", "-f", *found.split()], self.env, timeout=60)

    def save_checks(self, stop=None):
        tip = self.tip()
        self.data["used"] = True
        self.save(checks={"commit": tip, "items": self.check(stop=stop)})
        if stop and stop.is_set():
            self.end_checks()

    def preview(self):
        self.save(used=True, preview="starting")
        code, output = self.compose("up", "-d", "--build", "--wait", "--wait-timeout", "240", "web", timeout=900)
        port = "" if code else self.compose("port", "web", "80", timeout=30)[1].strip()
        if not re.fullmatch(r"127\.0\.0\.1:[1-9][0-9]*", port):
            self.remove_stack()
            raise Failed("The preview did not start.\n" + plain(output, 2000))
        self.save(preview=f"http://{port}")

    def remove_stack(self):
        """Remove only this change's own containers, images and volumes."""
        if not self.data.get("used"):
            return
        code, output = self.compose("--profile", "tools", "down", "--volumes", "--rmi", "local", timeout=180,
                                    remove=True)
        if code:
            raise Failed("The preview was not removed.\n" + plain(output, 1000))
        self.save(used=False, preview="")

    # --- What the page asks for.

    def view(self, running=False, busy=""):
        data = self.data
        shown = {"task": data["task"], "state": data["state"], "branch": self.branch, "path": str(self.code), "runId": data["run"],
                 "base": data["base"], "commit": data["last"], "running": running, "busy": busy,
                 "error": data["error"], "files": data.get("files", []), "hidden": 0, "checks": [],
                 "unchecked": [], "behind": 0, "conflicts": data["conflicts"], "unsaved": False,
                 "preview": {"url": data["preview"] if data["preview"].startswith("http") else ""},
                 "canApprove": False, "why": "", "mergedAs": data["mergedAs"],
                 "ignored": [], "more": [], "ended": data.get("ended", ""), "outcome": data.get("outcome")}
        if data["state"] != "open":
            return shown
        try:
            tip = self.tip()
            if tip != data["base"]:
                files, hidden, paths = self.files()
                saved = data["checks"].get("items", []) if data["checks"].get("commit") == tip else []
                done = {item["name"]: item for item in saved}
                inside = {name: area[0] + "/" for name, area in AREAS.items()}
                shown.update(
                    commit=tip, files=files, hidden=hidden, behind=self.behind(), more=paths[len(files):len(files) + hidden],
                    checks=[done.get(name) or {"name": name, "status": "Not run", "detail": ""}
                            for name, folder in inside.items() if any(p.startswith(folder) for p in paths)],
                    unchecked=[p for p in paths
                               if not p.endswith(".md") and not p.startswith(tuple(inside.values()))][:50])
            if not running and not busy:
                dirty, ignored = self.pending()
                shown.update(unsaved=dirty or self.merging(), ignored=ignored[:50])
        except (Failed, OSError, subprocess.SubprocessError) as error:
            why = str(error) if isinstance(error, Failed) else "The change could not be read"
            return {**shown, "error": why, "why": why, "unsaved": isinstance(error, Unsafe) and not running and not busy}
        for unmet, why in ((running, "An agent is working on it"), (busy, busy),
                           (shown["unsaved"], "Some edits are not saved. Continue the change to save them"),
                           (not shown["commit"], "Nothing is saved yet"),
                           (shown["conflicts"], "It conflicts with newer work on main. Ask the agent to resolve it"),
                           (shown["behind"], "Main has newer work. Update first"),
                           (not shown["files"], "It changes nothing")):
            if unmet:
                return {**shown, "why": why}
        return {**shown, "canApprove": True}

    def approve(self, commit):
        """Fast-forward local main to exactly this commit. Local edits in the main checkout are kept."""
        with self.repo.integrating():
            root = self.repo.root
            if self.repo.run(["-C", str(root)], ["symbolic-ref", "--short", "HEAD"], root) != MAIN:
                raise Failed(f"The main checkout is not on {MAIN}")
            if self.tip() != commit or self.dirty() or self.merging():
                raise Failed("The change moved. Review it again")
            if self.behind():
                raise Failed("Main has newer work. Update first")
            # Saved first, so a helper that dies in between still finishes this later.
            self.save(approving=commit, files=self.files()[0])
            code, output = self.repo.run(["-C", str(root)], ["merge", "--ff-only", "--no-overwrite-ignore", commit],
                                         root, check=False)
            if code or self.repo.head() != commit:
                self.save(approving="")
                raise Failed("Main was not changed. Git said:\n" + plain(output, 600))
        self.save(state="merged", mergedAs=commit, last=commit, cleaning=True, told=False)
        self.leave()

    def reject(self):
        kept = ""
        if self.code.is_dir():
            try:
                self.commit("Rejected in chat. Kept on this branch.", force=True)
            except Unsafe as error:
                kept = f"{error}. So the copy was not saved or removed. It is in {self.code}"
        self.save(state="rejected", last=self.tip(), files=self.files()[0], cleaning=True, kept=kept)
        self.leave()

    def leave(self):
        """Remove the stack and the clean worktree. A rejected branch stays, so the work can be recovered.
        Every step can run again, so clean-up that was cut short is finished later."""
        problems = []

        def worktree():
            if not Path(self.data["gitDir"]).exists():
                return
            if self.code.is_dir():
                self.inspect()
            self.pointer(True)
            self.git("worktree", "unlock", str(self.code), tree=False, check=False)
            self.git("worktree", "remove", str(self.code), tree=False)

        def branch():
            if self.git("branch", "--list", self.branch, tree=False):
                self.git("branch", "-d", self.branch, tree=False)

        for step in (self.remove_stack, *(() if self.data.get("kept") else (worktree,)),
                     *((branch,) if self.data["state"] == "merged" else ())):
            try:
                step()
            except Failed as error:
                problems.append(str(error))
        shutil.rmtree(self.tmp, ignore_errors=True)
        self.save(cleaning=bool(problems), error="Clean-up is not complete. It is tried again when the helper restarts. "
                  + " ".join(problems) if problems else self.data.get("kept", ""))

    def update(self):
        conflicts = self.merge_main(keep=False)
        self.save(conflicts=conflicts)
        if conflicts:
            raise Failed("Newer work on main changes the same lines. Ask the agent to resolve it")


class Repo:
    """The main checkout, found from any of its worktrees."""

    def __init__(self, root, env):
        self.env = {**env, "GIT_TERMINAL_PROMPT": "0", "GIT_OPTIONAL_LOCKS": "0"}
        self.root = Path(root)
        first = self.run(["-C", str(root)], ["worktree", "list", "--porcelain"], root).split("\n")[0]
        self.root = Path(first.removeprefix("worktree ")).resolve()
        self.common = Path(self.run(["-C", str(self.root)], ["rev-parse", "--path-format=absolute",
                                                          "--git-common-dir"], self.root)).resolve()

    def run(self, where, args, cwd, check=True):
        """One Git command without hooks, file monitors, signing prompts or submodules."""
        done = subprocess.run(
            ["git", *where, "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c",
             "commit.gpgSign=false", "-c", "core.quotePath=false", "-c", "submodule.recurse=false", "-c", "color.ui=false",
             *args],
            cwd=cwd, env=self.env, stdin=subprocess.DEVNULL, capture_output=True, timeout=120)
        output = done.stdout.decode(errors="replace")
        if not check:
            return done.returncode, output + done.stderr.decode(errors="replace")
        if done.returncode:
            raise Failed(f"Git could not {args[0]}. {plain(done.stderr.decode(errors='replace'), 400)}")
        return output.rstrip("\n")

    def head(self):
        return self.run(["--git-dir", str(self.common)], ["rev-parse", f"refs/heads/{MAIN}"], self.root)

    @contextlib.contextmanager
    def integrating(self):
        """The lock every Atlas integration takes."""
        with open(self.common / "atlas-integrate.lock", "a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise Failed("Another change is being merged. Try again") from None
            yield


class Changes:
    """The changes of one Atlas, by task. A task has at most one open change."""

    def __init__(self, folder, root, env, log, approved=lambda change: None):
        """approved(change) records on its task what the operator approved. It may run more than once."""
        self.folder, self.log, self.approved = folder, log, approved
        self.env = {**env, "DOCKER_CLI_HINTS": "false"}
        self.lock = threading.RLock()
        self.running, self.busy, self.open = set(), {}, {}
        self.threads, self.closing = [], threading.Event()
        self.repo, self.reason = None, ""
        try:
            self.repo = Repo(root, self.env)
        except (Failed, OSError, subprocess.SubprocessError):
            self.reason = "The Atlas folder is not a usable Git repository"
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.held = open(folder / "lock", "a")
        try:  # Two helpers would remove each other's copies and previews. The system frees this when one dies.
            fcntl.flock(self.held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.repo, self.reason = None, "Another chat helper is using this Atlas"
        for file in folder.glob("T-*/*/change.json") if self.repo else ():
            try:  # A helper that was killed leaves its preview running.
                self.tidy(self.load(file.parent))
            except (OSError, ValueError, KeyError):
                log("a saved change could not be read")

    def load(self, folder):
        return self.open.setdefault(folder, Change(folder, self.repo, self.env))

    def tidy(self, change):
        """Finish in the background what an ended helper or a failed step left."""
        task, data = change.data["task"], change.data
        untold = data["state"] == "merged" and data.get("told") is False
        if not (data.get("used") or data.get("cleaning") or untold):
            return
        with self.lock:
            if task in self.busy or task in self.running:
                return
            self.busy[task] = "Cleaning up"

        def work():
            try:
                self.clean(change)
            except Exception as error:
                self.log(f"clean-up failed {type(error).__name__}")
            finally:
                self.busy.pop(task, None)

        thread = threading.Thread(target=work, daemon=True)
        self.threads.append(thread)
        thread.start()

    def clean(self, change):
        if change.data.get("used"):
            change.end_checks()
        if change.data.get("cleaning"):
            change.leave()
        elif change.data.get("used"):
            change.remove_stack()
        if change.data["state"] == "merged" and change.data.get("told") is False:
            self.approved(change)

    def latest(self, task):
        with self.lock:
            folders = sorted((self.folder / task).glob("*/change.json"), key=lambda f: int(f.parent.name))
            if not folders or not self.repo:
                return None
            change = self.load(folders[-1].parent)
        if change.data["state"] == "open" and task not in self.busy and task not in self.running:
            with contextlib.suppress(Failed, OSError, subprocess.SubprocessError):  # Merged outside the chat, or just before a crash.
                tip = change.tip()
                merged, _ = self.repo.run(["--git-dir", str(self.repo.common)],
                                          ["merge-base", "--is-ancestor", tip, f"refs/heads/{MAIN}"],
                                          self.repo.root, check=False)
                if not merged and tip != change.data["base"] and not change.dirty():
                    # Only an approval in the chat is recorded on the task.
                    change.save(state="merged", mergedAs=tip, last=tip, cleaning=True,
                                told=change.data.get("approving") != tip)
                    self.tidy(change)
        return change

    def view(self, task):
        change = self.latest(task)
        return change and change.view(task in self.running, self.busy.get(task, ""))

    def begin(self, task, title):
        """The open change of a task, or a new one from main. Raises Refused."""
        if self.reason:
            raise Refused(self.reason)
        change = self.latest(task)
        with self.lock:
            if task in self.running or task in self.busy:
                raise Refused(self.busy.get(task) or "An agent is already working on this task")
            self.running.add(task)
        try:
            if not change or change.data["state"] != "open":
                change = self.create(task, title)
            change.tmp.mkdir(exist_ok=True)
            change.problem = ""
            try:
                if change.merging() or change.commit("Edits from an interrupted run"):
                    if change.data["conflicts"] and not change.merging():
                        change.merge_main(keep=True)
            except Unsafe as error:
                change.problem = str(error)
            # The agent can run checks from its own process, so there may be a stack to remove later.
            change.save(error="", conflicts=[], used=True, ended="", outcome=None)
            return change
        except (Failed, OSError, subprocess.SubprocessError) as error:
            self.running.discard(task)
            raise Refused(str(error) if isinstance(error, Failed) else "The separate copy could not be made") from None

    def create(self, task, title):
        number = 1 + max((int(f.name) for f in (self.folder / task).glob("[0-9]*")), default=0)
        folder, name = self.folder / task / str(number), "chat-" + task
        taken = self.repo.run(["--git-dir", str(self.repo.common)],
                              ["for-each-ref", "--format=%(refname:short)", f"refs/heads/{name}*"], self.repo.root).split()
        branch = next(b for b in (name, *(f"{name}-{n}" for n in range(2, 1000))) if b not in taken)
        base = self.repo.head()
        folder.mkdir(mode=0o700, parents=True)
        self.repo.run(["--git-dir", str(self.repo.common)],
                      ["worktree", "add", "--lock", "-q", "-b", branch, str(folder / "code"), base], self.repo.root)
        pointer = (folder / "code/.git").read_text().strip().removeprefix("gitdir: ")
        change = Change(folder, self.repo, self.env, {
            "task": task, "title": title, "state": "open", "branch": branch, "base": base, "last": "",
            "gitDir": pointer, "project": f"atlas-chat-{task.lower()}-{secrets.token_hex(4)}", "session": "", "run": "",
            "checks": {}, "conflicts": [], "error": "", "preview": "", "mergedAs": "", "used": False})
        change.save()
        self.open[folder] = change
        return change

    def act(self, task, action, commit):
        """Start one action on the commit the page shows. It goes on in the background."""
        change = self.latest(task)
        if not change or change.data["state"] != "open" and not (action == "preview-stop" and change.data.get("used")):
            raise Refused("There is no open change for this task")
        view = change.view(task in self.running, self.busy.get(task, ""))
        with self.lock:
            if task in self.running or task in self.busy:
                raise Refused(self.busy.get(task) or "An agent is working on this change")
            if commit != view["commit"]:
                raise Refused("The change moved since it was shown. Review it again")
            if action == "approve" and not view["canApprove"]:
                raise Refused(view["why"])
            if action in ("update", "preview") and (not commit or view["unsaved"]):
                raise Refused("Continue the change first, so its edits are saved")
            self.busy[task] = {"approve": "Putting it on local main", "reject": "Removing the separate copy",
                               "update": "Updating and checking", "preview": "Starting the preview",
                               "preview-stop": "Removing the preview"}[action]
        change.save(error="")

        def work():
            try:
                if action == "approve":
                    change.approve(commit)
                    self.approved(change)
                elif action == "reject":
                    change.reject()
                elif action == "update":
                    if change.data["preview"]:
                        change.remove_stack()  # It would show the older code.
                    change.update()
                    change.save_checks(self.closing)
                elif action == "preview":
                    change.preview()
                else:
                    self.clean(change)
            except Failed as error:
                change.save(error=str(error))
            except Exception as error:  # Never log the content.
                self.log(f"change {task} {action} error {type(error).__name__}")
                change.save(error="The helper could not finish this. Try again")
            finally:
                self.busy.pop(task, None)

        thread = threading.Thread(target=work, daemon=True)
        self.threads.append(thread)
        thread.start()
        return change

    def close(self):
        """Wait for actions, then remove the previews this helper started."""
        self.closing.set()
        for thread in self.threads:
            thread.join(60)
        done = len(self.threads)
        for change in self.open.values():
            self.tidy(change)
        for thread in self.threads[done:]:
            thread.join(200)
        self.held.close()
