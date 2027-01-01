#!/bin/sh
# Fixes /data's ownership to the unprivileged `node` user before dropping
# root, then execs the real command as that user. Needed on every start, not
# just first boot: a fresh named volume is created owned by root by Docker
# itself, and an existing volume from before this image ran as non-root
# already has its encrypted store/key files owned by root too - either way,
# the `node` user (see the USER-less Dockerfile note) can't read them without
# this. Cheap to always run - this directory only ever holds two small files.
set -e
chown -R node:node /data
# The second place for backups (optional): Docker makes a missing folder as root.
if [ -d /backups ] && ! su-exec node test -w /backups; then chown node:node /backups || true; fi
# Intel GPU (optional): give `node` the group that owns the render device, whatever its id is on
# this host, so ffmpeg can use hardware encoding. su-exec takes the user's groups from /etc/group.
if [ -e /dev/dri/renderD128 ]; then
  gid=$(stat -c %g /dev/dri/renderD128)
  grp=$(getent group "$gid" | cut -d: -f1)
  if [ -z "$grp" ]; then grp=hostrender; addgroup -g "$gid" "$grp"; fi
  addgroup node "$grp" 2>/dev/null || true
fi
exec su-exec node "$@"
