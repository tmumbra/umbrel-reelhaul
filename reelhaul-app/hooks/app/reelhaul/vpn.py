"""The VPN for Local: turns what the user pasted into settings for Gluetun, which runs the VPN."""
import base64
import binascii
import ipaddress
import os
import re
import socket

from .net import Problem

NAMES = {
    "": "No VPN",
    "proton": "Proton VPN",
    "mullvad": "Mullvad",
    "airvpn": "AirVPN",
    "nord": "NordVPN",
    "surfshark": "Surfshark",
    "other": "Other",
}
# These work with a key alone. The others also need the rest of the WireGuard file.
_KEY_ONLY = {"proton": {"VPN_SERVICE_PROVIDER": "protonvpn", "PORT_FORWARD_ONLY": "on"},
             "nord": {"VPN_SERVICE_PROVIDER": "nordvpn"}}
_ALWAYS = {"VPN_TYPE": "wireguard", "FIREWALL_INPUT_PORTS": "9091,9696", "VPN_INTERFACE": "tun0",
           # Lighter, and no questions to other companies.
           "BLOCK_MALICIOUS": "off", "PUBLICIP_ENABLED": "false", "VERSION_INFORMATION": "off"}


def settings(provider, pasted):
    """The settings for Gluetun, from a WireGuard key or a whole WireGuard file."""
    if provider not in NAMES or not provider:
        raise Problem("Choose a VPN first")
    pasted = str(pasted or "").strip()
    if not pasted:
        raise Problem("Paste your key first")
    if "[interface]" in pasted.lower():
        return dict(_ALWAYS, **_from_file(pasted))
    if provider not in _KEY_ONLY:
        raise Problem(
            "%s needs the whole WireGuard file. Open it, copy everything, and paste it here."
            % (NAMES[provider] if provider != "other" else "This VPN")
        )
    return dict(_ALWAYS, WIREGUARD_PRIVATE_KEY=_key(pasted), **_KEY_ONLY[provider])


def _key(text):
    try:
        if len(base64.b64decode(text, validate=True)) == 32:
            return text
    except (binascii.Error, ValueError):  # not a key
        pass
    raise Problem("That is not a WireGuard key")


def _from_file(text):
    """Read the few lines that matter. Nothing else in the file is used, so it cannot change
    anything else.
    """
    parts, part = {"interface": {}, "peer": {}}, None
    for line in text.splitlines():
        line = line.split("#")[0].strip()
        if re.match(r"^\[\w+\]$", line):
            part = parts.get(line[1:-1].lower())
        elif part is not None and "=" in line:
            name, _, value = line.partition("=")
            part[name.strip().lower()] = value.strip()
    mine, server = parts["interface"], parts["peer"]
    try:
        addresses = [str(ipaddress.ip_interface(a.strip())) for a in mine["address"].split(",")]
        host, _, port = server["endpoint"].rpartition(":")
        found = {
            "VPN_SERVICE_PROVIDER": "custom",
            "WIREGUARD_PRIVATE_KEY": _key(mine["privatekey"]),
            "WIREGUARD_PUBLIC_KEY": _key(server["publickey"]),
            "WIREGUARD_ADDRESSES": ",".join(a for a in addresses if ":" not in a),
            "WIREGUARD_ENDPOINT_IP": _address(host.strip("[]")),
            "WIREGUARD_ENDPOINT_PORT": str(int(port)),
        }
    except (KeyError, ValueError):
        raise Problem(
            "Something is missing in that WireGuard file. Copy all of it and paste it again."
        )
    if server.get("presharedkey"):
        found["WIREGUARD_PRESHARED_KEY"] = _key(server["presharedkey"])
    return found


def _address(host):
    """Gluetun needs the number of the server, not its name."""
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:  # it is a name
        pass
    try:
        return socket.getaddrinfo(host, None, socket.AF_INET)[0][4][0]
    except OSError:
        raise Problem("Cannot find that VPN server: %s" % host[:80])


def write(folder, values):
    """Hand the settings to the VPN, in a private file."""
    values = dict(values, **_ALWAYS)  # settings saved by an older version may miss something
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "settings")
    fd = os.open(path + ".new", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("".join("%s=%s\n" % pair for pair in sorted(values.items())))
    os.replace(path + ".new", path)
