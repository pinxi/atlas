FROM alpine:3.22.1
RUN apk add --no-cache busybox-extras git git-daemon && mkdir -p /www/cgi-bin && \
    ln -s /usr/libexec/git-core/git-http-backend /www/cgi-bin/git && \
    git config --system --add safe.directory '/repos/*'
ENV GIT_PROJECT_ROOT=/repos GIT_HTTP_EXPORT_ALL=1
CMD ["httpd", "-f", "-p", "8080", "-h", "/www"]
