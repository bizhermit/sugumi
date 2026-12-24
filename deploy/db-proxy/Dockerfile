# ロードバランサー（`deploy/lb/Dockerfile`）と同じnginxを使用するため、更新する場合は一致させる。
FROM nginx:1.30.6-alpine@sha256:0e52bd054126cdc040b1276c0af347aeb02a41b9cfe305d6094767ac30e97949

RUN rm -r /etc/nginx/conf.d
COPY nginx.conf /etc/nginx/nginx.conf
