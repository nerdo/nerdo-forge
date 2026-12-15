---
name: "command-secrets"
description: "Give a command its OpenBao keys through SecretSpec on Dannel's machines: store the key, add a profile that names each variable's full OpenBao path and field, add the bin/ wrapper, and check it. Use PROACTIVELY when a command needs a token or key from OpenBao, when a CLI is set up or a key is added or rotated, before running a CLI that may need auth (look for `<command>+` first), or when the user says secretspec, sec set, with_secrets, 'give X its keys', or names an environment variable a command reads."
---

# Command Secrets

One command, one profile. A profile is the set of keys one command gets. The secrets-enabled command is
`<command>+`; the plain `<command>` runs with no keys. Each key names its own OpenBao path and field, so one profile can mix trees: `dannel/github` and `dannel/tsi/n8n` sit together in `[profiles.claude]` today.

## The secrets-enabled command

When a command may need a credential, look for `<command>+` on `PATH` before running the plain command.

- `<command>+` runs the same program with its profile's keys added to that one run.
- `<command>` runs the program alone. A CLI that needs a token then reports itself unauthenticated.
- `with_secrets <profile> <command> <args…>` is the verbose form. It runs the same program with the same keys and needs no link, so it works for a one-off and for a program that has no `+` yet.

Setting a CLI up includes its `<command>+` link. A command wired without the link leaves the next caller with the plain program and no keys.

## Prerequisites check

Run these first. Each failure names what to set up.

- `command -v secretspec` prints a path.
- `~/personal/settings/secretspec/secretspec.toml` exists.
- The keyring holds the OpenBao login. On Linux, `secret-tool lookup service strflt-openbao-dannel username role_id | wc -c` prints 36. On the Mac, `security find-generic-password -s strflt-openbao-dannel -a role_id >/dev/null` succeeds. Never run `secret-tool search`: it prints the secret id.
- `sec` is available: a zsh function from `~/personal/settings/secretspec/sec.zsh`, loaded by `zsh/custom/150-secretspec`.

When a machine has no login, add one by the procedure in strflt-system-administration `machines/joker/openbao/dannel/README.md`.

## Where the keys live

| Part | Value |
|---|---|
| Mount | `kv` at `https://scrts.strflt.com` |
| Item | a full path under the mount: `dannel/<group>`, `dannel/tsi/<group>`, or another tree the login may read |
| Field | the environment variable's name, such as `VERCEL_TOKEN` |
| Login | AppRole `dannel` on Dannel's Mac, `dannel-read` on other machines, `tsi` on `tsi`; credentials come from keyring item `strflt-openbao-dannel` |

SecretSpec already carries the path per variable: `refs = { bao = { item = "<path under kv>", field = "<field>" } }`. A shared key from another tree works when the login's policy allows that path. No base path is assumed anywhere in the manifest.

## Add or change a key

Writing needs a login with `create` and `update`: policy `dannel`, on Dannel's Mac. A machine on `dannel-read`
answers `HTTP 403`, so a key for another machine is stored on the Mac.

Store the value without printing it. At a terminal `sec set` reads a hidden prompt. From the clipboard, pipe it:

```sh
pbpaste | sec set kv/dannel/vercel/cdriveformat token
```

Every `sec` command takes the whole OpenBao path, mount first, and puts nothing in front of it: `kv/` followed by the profile's `item`. A path without the mount (`sec set dannel/vercel/cdriveformat token`) fails; it is not stored under `kv/dannel/`. Write the whole path in every `sec` command you give Dannel.

`sec set` keeps the item's other fields and clears SecretSpec's cache for that key. When another tool changed the key, clear the profile's cache yourself:

```sh
secretspec -f ~/personal/settings/secretspec/secretspec.toml cache clear --profile <profile>
```

## Give a command its keys

1. Add a profile to `~/personal/settings/secretspec/secretspec.toml`. One line per variable, each with its own ref:

```toml
[profiles.vercel]
VERCEL_TOKEN = { description = "Vercel CLI (reads VERCEL_TOKEN); token scoped to the cdriveformat team", refs = { bao = { item = "dannel/vercel/cdriveformat", field = "token" } } }
```

2. Add the wrapper beside the manifest. `bin/<name>+` is the secrets-enabled command. `bin/<name>` gives the keys to every caller, which a program that runs the command itself needs (Orca runs `gh`):

```sh
ln -s ../commands/with-secrets/with-secrets ~/personal/settings/bin/vercel+
```

The wrapper runs the first real program of that name on `PATH` through `secretspec run --profile <name>`. A program that shares another's profile gets its own symlink and a row in the table at the top of `commands/with-secrets/with-secrets`.

3. Add the name to `~/personal/settings/secretspec/not-exported` when `~/.secrets/export/` exported that variable before.
4. Run `~/personal/settings/zsh/tests/run`. It fails while a profile has neither a `bin/` command nor a place in the on-demand list.

## Check it

- `with_secrets` lists every profile. The new name appears.
- `with_secrets <profile>` lists the keys that profile provides, each with its profile.
- `with_secrets <profile> <command> …` runs the command with those keys.
- A missing key fails loudly: `with_secrets <profile> /bin/echo ok` prints `Secret 'NAME' is required but not set` and runs nothing.
- The child process gets the keys and does not get the OpenBao login. This prints 0 for the login and 1 for the key (checked 2026-12-13):

```sh
secretspec -f ~/personal/settings/secretspec/secretspec.toml run --profile gh --reason check -- \
  /bin/sh -c 'env | cut -d= -f1 | grep -c "^BAO_"; env | cut -d= -f1 | grep -c "^GITHUB_TOKEN$"'
```

## Never print a value

- `sec get` copies the value to the clipboard at a terminal; in a pipe it writes the value to stdout. Pipe it into the command that needs it.
- `secretspec get` writes the value to stdout. Treat it the same way.
- Do not put a value in a shell variable, a command line, or a file inside a repository.

## Undo

Delete the profile's lines and the `bin/` symlink. `sec` cannot delete: an item is removed in OpenBao's web interface, or left in place with its value unused.
