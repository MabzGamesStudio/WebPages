FROM alpine:3.20
RUN apk add --no-cache tor && mkdir -p /var/lib/tor && chown tor /var/lib/tor
COPY torrc /etc/tor/torrc
USER tor
CMD ["tor", "-f", "/etc/tor/torrc"]
