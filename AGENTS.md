# AGENTS.md

Instructions for anyone (people and coding agents) changing the Airwaves OS
control app. The rest of the repository guide is in [CLAUDE.md](CLAUDE.md).

## Release channels: dev, then beta, then stable

The control app ships inside the `airwaves-gateway` image built by
[airframesio/airwaves-os](https://github.com/airframesio/airwaves-os). Devices
follow one of three channels there (`releases/dev.json`, `beta.json`,
`stable.json`). The rule:

- **Every change flows dev -> beta -> stable.** A change lands on `main` (dev)
  first, then goes to beta, then to stable.
- **Never ship to stable only.** Stable is never ahead of beta or dev. If
  something has to reach stable quickly (a hotfix), it also goes into beta and
  dev.
- **dev has everything in beta, and beta has everything in stable**
  (stable <= beta <= dev).

The channel manifests and their checks live in airwaves-os: see its
`AGENTS.md` (`scripts/channels.py check` / `sync`, and `pin-manifest.py`,
which brings beta and dev up to a new stable release).

Releases:

- One release at a time; other work rides along in the next one.
- Bump `package.json` with the manager `Cargo.toml` and tag `vX` in BOTH this
  repo and airwaves-os: the gateway build clones this repo at that tag.
- Tags and manifest pushes need Kevin's go-ahead.

## Conventions

- Branch names start with `feature/`, `fix/`, `chore/` or `docs/`, never
  `claude/`.
- US English in all user-facing text.
