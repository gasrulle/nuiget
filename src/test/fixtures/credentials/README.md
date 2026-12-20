# Credential fixtures (UX-P7.19)

`src/extension.credentials.test.ts` copies this folder into a scratch directory in its `beforeAll` and builds it there
through the real dotnet runner: `CredentialProbe` is packed as `Nuiget.CredentialProbe` 1.0.0 and 1.1.0 (metadata and
`icon.png`, no assembly), which the local feed of `src/test/credentialFeed.ts` serves, and `StandInPlugin` is built as a
stand-in for a credential provider plugin that answers only `-U <url> -N -F Json`. Nothing writes this folder: a build
here would leave `bin/` and `obj/` in the tracked tree.
