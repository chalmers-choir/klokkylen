# Klokkylen

Klokkylen keeps track of the drinks at Klok. Members see what's in the fridge. Admins record purchases, stock counts and write-offs, and follow what the stock is worth. Everyone signs in with CSK Hub.

It runs at [klokkylen.chalmerssangkor.se](https://klokkylen.chalmerssangkor.se).

## Get started

Install [Bun](https://bun.sh/) and Docker with Compose, then run:

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

Open <http://127.0.0.1:5173> and sign in as **Lokal admin** or **Lokal medlem**. The [development guide](docs/development.md) covers the rest.

## Where to go next

| I want to…                            | Read                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Develop Klokkylen on my computer      | [Development](docs/development.md)                                                           |
| Find my way around the code           | [Architecture](docs/architecture.md)                                                         |
| Understand stock, costs and the terms | [Domain](docs/domain/README.md)                                                              |
| Run or write tests                    | [Testing](docs/testing.md)                                                                   |
| Configure, deploy or troubleshoot     | [Operations](docs/operations.md)                                                             |
| Know why something was decided        | [Decision records](docs/adr)                                                                 |
| Release a version                     | [CSK's release guide](https://github.com/chalmers-choir/.github/blob/main/docs/releasing.md) |
| Find or report work                   | [Issues](https://github.com/chalmers-choir/klokkylen/issues)                                 |
| See what changed in a version         | [Releases](https://github.com/chalmers-choir/klokkylen/releases)                             |

## Shared across CSK

- [`.github`](https://github.com/chalmers-choir/.github): releases, versioning, shared workflows and the runtime contract every app follows.
- [`csk-infra`](https://github.com/chalmers-choir/csk-infra): servers, stacks, secrets, databases and storage.
- [`csk-shared`](https://github.com/chalmers-choir/csk-shared): packages the apps share.
