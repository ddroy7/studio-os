# LAN deployment (office network)

> **Status: LAN access has NOT been tested by the developer in a real office network.** The code paths (binding to `0.0.0.0`, LAN address detection, cookies, WebSocket origin check) exist and the localhost default is covered by automated tests, but multi-PC use on Dialogue Studio's network, Windows firewall behaviour on the office PCs, NAS/UNC access under the server account, and HTTPS with an office certificate have not been verified. Test carefully and report results.

## Model

One office PC (the "server PC") runs Dialogue Studio OS. Other PCs use a browser to open `http://<server-ip>:8780`. Nothing is installed on the other PCs. The server reads project folders from its own disks or from network shares it can reach.

## Before enabling

- [ ] The server PC stays on during office hours (and at 02:00 if you rely on the automatic daily backup).
- [ ] Windows sign-in protects the server PC; only trusted people have local accounts on it.
- [ ] The office network is a private LAN behind a router/firewall; Windows marks it as **Private** (Settings → Network & Internet → properties → *Private network*).
- [ ] The setup wizard has been completed (until then anyone reaching the server could complete it).
- [ ] The administrator explicitly approves enabling LAN access.

## Enable

1. Sign in as a user with `settings.manage` → *Settings → Network* → enable office-network access, optionally change the port (1024–65535), and confirm that this is a private office network not exposed to the internet. (API: `POST /api/settings/network {"lan_enabled": true, "confirm": true}`.) The change is written to `config.json` and audited.
2. **Restart the server** (control panel → *Restart server*, or `scripts/stop.sh && scripts/start.sh`). The server then binds `0.0.0.0:<port>` and prints "office network".
3. The response and *Settings* show detected LAN addresses (e.g. `http://192.168.1.20:8780`).

To disable: switch it off and restart; the server binds `127.0.0.1` again.

## Windows firewall (Private profile only)

Either tick the installer task *Allow office-network access on the PRIVATE network profile only*, or run in an elevated prompt:

```bat
netsh advfirewall firewall add rule name="Dialogue Studio OS" dir=in action=allow protocol=TCP localport=8780 profile=private
```

Use your port if you changed it. Do **not** create rules for the Public or Domain profiles unless your IT administrator decides so, and never disable the firewall. The uninstaller removes the rule named "Dialogue Studio OS".

## Static IP / stable name

Give the server PC a fixed address so bookmarks keep working:

* Preferred: a **DHCP reservation** for the server PC's MAC address in the office router.
* Alternative: a static IP outside the router's DHCP range.
* Optional: a local DNS name (router or internal DNS), e.g. `dsos.office.lan`.

## HTTPS with an office certificate (optional, untested)

Without TLS, passwords and data cross the office network unencrypted. To enable HTTPS:

1. Obtain a certificate for the server's name/IP from the office's internal CA (or a certificate the office manages). Do not use self-signed certificates without distributing trust to all PCs, or browsers will warn.
2. Save the PEM certificate and key on the server PC in a folder only administrators can read (not in the repository).
3. Edit `<data>/configuration/config.json`: `"tls_cert": "C:\\path\\server.crt"`, `"tls_key": "C:\\path\\server.key"`.
4. Restart. The server serves HTTPS on the same port; cookies get the `Secure` flag; LAN URLs shown in Settings switch to `https://`.


## Project folders on a NAS / file server (UNC paths)

* Register the share by its UNC path, e.g. `\\NAS01\Projects` — not a mapped drive letter (drive mappings belong to a user's logon session and may not exist for the server process).
* The Windows account that runs the server must have **read** access to the share. Read-only access is sufficient and recommended: the application never writes there.
* UNC roots use periodic reconciliation scans (default every 30 minutes) instead of change events; adjust *scan interval* per location.
* If the NAS is offline, the location shows *disconnected*, records are kept, and administrators get a notification.
* Large shares: the first scan hashes every file up to 64 MB (configurable per location); expect it to take a while over the network.

## Never expose to the internet

* **Do not port-forward** the server port on the router, do not put it in a DMZ, do not publish it via tunnelling services.
* For remote work, use the office's VPN (if any) to join the LAN; the application itself has no remote-access feature.

## Verify from another PC

1. From a second office PC: open `http://<server-ip>:8780` → login page appears.
2. Sign in, open the Messenger and a file preview to confirm WebSocket and file serving.
3. From a device **not** on the office network (e.g. phone on mobile data): the address must **not** be reachable.
4. Record results (which PCs, browsers, OK/failed) — this is the first real LAN test.

## Troubleshooting

| Symptom | Check |
|---|---|
| Other PCs time out | Server restarted after enabling? Firewall rule on Private profile and network marked Private? Correct IP (`ipconfig`)? |
| Works on the server PC only | Still bound to 127.0.0.1 — confirm *Settings → Network* shows LAN enabled and the server was restarted. |
| Login works but live updates do not | WebSocket blocked by a proxy, or `Origin` ≠ `Host` (e.g. accessing through a reverse proxy that rewrites Host). Access the server directly. |
| NAS location disconnected | Server account lacks rights to the share, or the NAS was asleep/offline. |
