const fs = require("fs"),
  esbuild = require("esbuild");
for (const [entry, filename, title] of [
  ["Explorer", "index", "Enterprise Explorer"],
  ["BankingPreviewEntry", "banking", "Commercial Banking"],
  ["OrdersEntry", "orders", "Orders"],
]) {
  const out = esbuild.buildSync({
    entryPoints: ["prototype/" + entry + ".tsx"],
    bundle: true,
    write: false,
    outdir: "out",
    minify: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  }).outputFiles;
  const part = (ext) => out.find((f) => f.path.endsWith(ext)).text;
  const icons = Object.fromEntries(
    fs
      .readdirSync("public/icons")
      .filter(
        (f) =>
          f.endsWith(".svg") &&
          [
            "asg",
            "ec2",
            "msk",
            "user",
            "cache",
            "internet",
            "aurora",
            "alb",
            "waf",
            "iam",
            "cloudwatch",
            "ssm",
            "vpc",
            "kms",
            "s3",
          ].includes(f.split(".")[0]),
      )
      .map((f) => [
        f.split(".")[0],
        "data:image/svg+xml;base64," +
          fs.readFileSync("public/icons/" + f).toString("base64"),
      ]),
  );
  fs.writeFileSync(
    "prototype/dist/" + filename + ".html",
    '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      title +
      " · Atlas</title><style>body{margin:0}" +
      part(".css") +
      '</style><div id="root"></div><script>window.icons=' +
      JSON.stringify(icons) +
      ";" +
      part(".js").replaceAll("</script", "<\\/script") +
      "</script></html>",
  );
}
