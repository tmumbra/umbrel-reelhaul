#!/bin/sh
# Owns the network that the engine and the search use. With a VPN chosen, Gluetun runs only while one of them works.
# /vpn is written by Reelhaul: "settings" holds NAME=value lines for Gluetun.
pid=""
running=""

names() { # who turns a website's name into its address: Docker, or with a VPN only Gluetun. The helpers share this file
  echo "nameserver $1" > /etc/resolv.conf
}

lock() { # nothing may leave, except to Reelhaul on the local network
  names 127.0.0.1
  iptables -P OUTPUT DROP && ip6tables -P OUTPUT DROP
}

open() {
  for tool in iptables ip6tables; do
    for chain in INPUT OUTPUT FORWARD; do $tool -P $chain ACCEPT; done
    $tool -F
  done
  names 127.0.0.11 # Gluetun leaves its own behind, and it no longer answers
}

stop() {
  [ -n "$pid" ] && kill "$pid" 2>/dev/null && wait "$pid"
  pid=""
}
trap 'stop; exit 0' TERM INT
lock # until the choice is known

while :; do
  vpn=$(cat /switch/vpn 2>/dev/null)
  settings=$(cat /vpn/settings 2>/dev/null)
  if [ "$vpn" = on ]; then
    [ "$running" = "$settings" ] || stop
    if [ ! -f /switch/run ] && [ ! -f /switch/search ]; then
      stop
      lock
    elif [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; then
      lock
      running="$settings"
      (
        while IFS= read -r line; do  # a key ends with "=", so the line must stay whole
          [ -n "$line" ] && export "$line"
        done < /vpn/settings
        exec /gluetun-entrypoint
      ) &
      pid=$!
    fi
  elif [ "$running" != off ]; then
    stop
    [ "$vpn" = off ] && open && running=off
  fi
  sleep 2 &
  wait $!
done
