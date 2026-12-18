# MikroTik Split Tunnel

[Русская документация](../README.md) · [Examples](../examples) · [Destination lists](../lists)

Build IPv4 policy routing scripts for RouterOS 7. A packet must match an ingress interface, a source network and a destination address list. Matching traffic uses a dedicated WireGuard exit. Other connections keep their usual routing. The generator runs offline and never connects to a router.

## Requirements

- A working internet uplink and a dedicated WireGuard interface with one enabled exit peer. The endpoint must be reachable through the ordinary uplink. Use the server's public key and set the exit peer's allowed addresses to cover your destinations, typically `0.0.0.0/0` for a dedicated exit. Keep the main default route through your ISP.
- The remote gateway needs forwarding, internet egress and a return path. Use masquerade on an addressed WG interface, a fixed tunnel IPv4 for src-nat, or routed mode with return routes and appropriate peer AllowedIPs on the server.
- Review your firewall first. Permit the necessary outbound traffic and replies. Protect the router and local networks from unsolicited tunnel traffic. The generator leaves firewall filters, peers and keys untouched.
- Exclude both directions of tunnel traffic from FastTrack. Active FastTrack rules block activation by default. Only set `fastTrackChecked` after reviewing every relevant rule. Review existing mangle, NAT, routing rules and hardware offload. New rules are appended.

## Generate

Download the project archive, extract it and open `index.html` locally. The Russian form offers a ZIP of the scripts and individual previews. The same generator works on the command line with Node.js 22.2+ or 24, without dependencies.

```sh
node cli.js examples/lan.json examples/smoke.txt
node cli.js examples/multi.json lists/expanded.txt lists/x-images.txt --out build/multi
node cli.js examples/existing.json
node --test
```

Copy an example to `local/` before editing. The default output is `build/<name>/`. Existing output directories are never overwritten.

| Field | Meaning |
|---|---|
| `name` | Unique list and table name. Reserve the associated `-bypass` list, `-select` chain and `st-<name>:` comment prefix |
| `tunnel` | Dedicated outbound WG interface |
| `inputs` | Pairs of `interface` and `source`, e.g. `bridge` and `192.168.88.0/24`. Use `@LAN` for an interface list, `/32` for a single host |
| `nat` | `masquerade`, a fixed source IPv4 address, or `none` |
| `mss` | Zero to disable or a measured TCP MSS limit for SYN packets in both tunnel directions |
| `exclude` | Additional bypass prefixes. Include management networks, public service IPs, port forwards and hairpin addresses. Private ranges are already excluded |
| `existingList` | Use an existing populated address list with the same name. Omit list files in this mode |
| `allowDefault` | Permit an explicit `0.0.0.0/0` entry. This covers external unicast IPv4 minus exclusions |
| `fastTrackChecked` | Skip the FastTrack guard after manual review |

The [original list](../lists/original.txt) has 236 prefixes. The [expanded snapshot](../lists/expanded.txt) has 315, also available as [13 separate groups](../lists/groups). Pick one version. Optionally add [10 DNS names](../lists/x-images.txt) for X images. These are point-in-time samples. Shared CDNs can include unrelated sites and coverage varies by location. Custom files accept IPv4, network prefixes or exact ASCII DNS names, one per line. Text following `#` is ignored.

## Import and verify

1. Back up your router and ensure independent management access. Review every file and test in a lab. Upload the .rsc files to Files. [RouterOS import](https://manual.mikrotik.com/docs/cli-reference/import/) can leave partial changes. Where supported, run `/import file-name=01-prepare.rsc verbose=yes dry-run` before `/import file-name=01-prepare.rsc verbose=yes`. Repeat the syntax check for each file.
2. Step 01 creates a separate table, a WireGuard route, a backup blackhole route and bypass entries. Traffic selection, NAT and MSS start disabled. Review rule order.
3. Import `02-destinations.rsc` unless using an existing list. This file only adds missing static entries. Review all entries and DNS results before activation.
4. Import `03-enable.rsc`, then `04-status.rsc`. Test new connections **from each selected client**. For the smoke test compare `curl -4 https://ipv4.icanhazip.com` with `curl -4 https://checkip.amazonaws.com`. Verify that only the first address belongs to your list. Check the ingress jump, mark and NAT counters.
5. For rollback use `05-disable.rsc`. This disables the tagged entry points, MSS and NAT. New traffic can now use the ordinary ISP, including previously selected destinations. Stop sensitive applications before rollback. The table and lists remain available for inspection.

Incoming VPN users need client-side routes to send internet traffic to this router. For example, `AllowedIPs = 0.0.0.0/0` in the client peer typically sends all IPv4 home for selection there. A separate VPN host must preserve source IPs, and the router needs return routes to the VPN subnet. Check that regular WAN NAT includes these sources.

Router-originated traffic and IPv6 are outside this policy. The backup blackhole only handles marked packets if the exit route becomes inactive. A stale handshake can coexist with an active route. This tool does not monitor remote reachability. Automated tests cover generated files and input handling, not RouterOS execution.

## License

The code and documentation are available under the [MIT License](../LICENSE). See the [list notes](../lists/README.md) for address data sources and limitations.
