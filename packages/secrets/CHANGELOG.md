# Change Log

All notable changes to the Zowe Secrets SDK package will be documented in this file.

## Recent Changes

- BugFix: Updated the `serde` dependency for technical currency. [#3039](https://github.com/zowe/zowe-cli/pull/3039)

## `8.44.2`

- BugFix: Updated the transitive `pin-project-lite` dependency for technical currency. [#3034](https://github.com/zowe/zowe-cli/pull/3034)

## `8.44.0`

- BugFix: Updated the transitive `futures-util` dependency to remove the unmaintained `pin-utils` crate. [#3005](https://github.com/zowe/zowe-cli/pull/3005)

## `8.38.0`

- BugFix: Removed the hard dependency on the `process.report` object when detecting the Linux libc variant. The `process.report` object is unavailable in some runtimes that embed Node, such as the VS Code extension host, where reading it threw a `TypeError` and prevented the keyring from loading at all. Detection now uses filesystem probes first and treats an inconclusive result as glibc. [#2898](https://github.com/zowe/zowe-cli/pull/2898)
- BugFix: The keyring loader now tries both the `gnu` and `musl` prebuilds on Linux, so an incorrect libc detection no longer prevents the module from loading. [#2898](https://github.com/zowe/zowe-cli/pull/2898)
- BugFix: When a prebuild cannot be loaded, the thrown error now lists every path searched and the underlying failure for each candidate, instead of surfacing only the last resolution error. [#2898](https://github.com/zowe/zowe-cli/pull/2898)

## `8.36.1`
- BugFix: Restricts the discretionary access control list (DACL) on Windows local named pipes so that access is for the owner only. [#2872](https://github.com/zowe/zowe-cli/pull/2872)

## `8.33.4`

- BugFix: Adjusted permissions for the macOS TLS socket to ensure secure use. [#2811](https://github.com/zowe/zowe-cli/pull/2811)

## `8.32.0`

- Enhancement: Added native certificate authentication support for macOS and Windows platforms. Implemented certificate retrieval from system keystores (macOS Keychain and Windows Certificate Store), identity context caching for signing operations, and native HTTPS clients with client certificate authentication. The implementation supports both exportable and non-exportable private keys through platform-specific cryptographic APIs (macOS Security framework and Windows CNG). [#2325](https://github.com/zowe/zowe-cli/issues/2325)

## `8.29.0`

- Enhancement: Added support for specifying the persistence level as an option when setting credentials. Note that this option only applies for Windows users; when a persistence level is provided and the user's operating system is Linux or MacOS, the option is ignored. [#2601](https://github.com/zowe/zowe-cli/issues/2601)

## `8.27.4`

- BugFix: Updated minimum supported version of Node from 18 to 20. Added Node 24 support. [#2616](https://github.com/zowe/zowe-cli/pull/2616)

## `8.27.0`

- BugFix: Updated the `adler` dependency to `adler2` for technical currency on MacOS. [#2600](https://github.com/zowe/zowe-cli/pull/2600)

## `8.24.2`

- BugFix: Fixed an issue where the buffer for error handling on Windows was passed by value instead of by reference. [#2545](https://github.com/zowe/zowe-cli/pull/2545)

## `8.18.3`

- BugFix: Fixed an error when accessing secrets on MacOS caused by socket file paths exceeding the maximum allowed length. [#2482](https://github.com/zowe/zowe-cli/pull/2482)

## `8.10.4`

- BugFix: Reduced number of keychain unlock prompts on MacOS for simultaneous access to secrets by multiple instances of the same application. [#2394](https://github.com/zowe/zowe-cli/pull/2394)

## `8.1.2`

- BugFix: Updated dependencies for technical currency. [#2289](https://github.com/zowe/zowe-cli/pull/2289)

## `8.0.0`

- MAJOR: v8.0.0 Release

## `8.0.0-next.202409191615`

- Update: Final prerelease

## `8.0.0-next.202407021516`

- BugFix: Updated dependencies for technical currency [#2188](https://github.com/zowe/zowe-cli/pull/2188)

## `8.0.0-next.202402211923`

- BugFix: Updated dependencies for technical currency. [#2057](https://github.com/zowe/zowe-cli/pull/2057)

## `8.0.0-next.202311132045`

- Major: First major version bump for V3

## `7.18.6`

- BugFix: Use `core-foundation-rs` instead of `security-framework` for macOS logic, as `security-framework` is now archived. [#1802](https://github.com/zowe/zowe-cli/issues/1802)
- BugFix: Resolve bug where `findCredentials` scenarios with one match causes a segmentation fault on Linux.

## `7.18.5`

- BugFix: Enable `KeyringError::Library` enum variant to fix building on FreeBSD targets.

## `7.18.4`

- BugFix: Separated module resolution logic during installation; added more error handling to provide a more graceful installation process.
- BugFix: Add static CRT when compiling Windows builds.
- Added OVERVIEW document to package: provides context on the Secrets SDK transition and how it affects Zowe CLI and Zowe Explorer.

## `7.18.2`

- BugFix: Adds logic to allow the `keyring` module to locate the current package directory for the `prebuilds/` folder.

## `7.18.1`

- Added README to package w/ description, instructions and examples of using the `keyring` module.

## `7.18.0`

- Initial release.
- `keyring` module added for interacting with OS-specific keyring/credential vaults. See [src/keyring](src/keyring/README.md) for information on this native module and how it can be used.
