# Switchable backends for core Zowe CLI commands

**Status:** Draft for discussion. Target release: Zowe V4 (Zowe CLI 9.x).

This document proposes a way for the core Zowe CLI commands to run against different mainframe APIs. Today `zowe zos-files list data-set` always calls z/OSMF. With this design, the same command could also be served over SSH, FTP, RSE or any other API for which a plug-in supplies a *backend*. z/OSMF remains the default, so existing users see no change.

## Use cases

- A site uses z/OSMF on production LPARs, but reaches its zVDT systems through SSH. Today its scripts must use `zowe zos-files list data-set` for the first and `zowe zssh list data-set` for the second. The site wants one set of scripts. This request is recorded in [zowe/zo#259](https://github.com/zowe/zo/issues/259).

- A site has no z/OSMF at all. It wants the documented core commands to work after installing one plug-in and changing one line of configuration.

- A plug-in author wants to support a new mainframe API. They want to implement the mainframe requests only, without redefining command syntax, help text, output formatting and examples.

## General approach

- A **backend** is an object that implements a standard set of z/OS operations, such as "list data sets" or "submit JCL". The set is based on the `MainframeInteraction` interfaces that Zowe Explorer already uses for the same purpose.

- Core commands keep ownership of syntax, help, prompts and output. A command handler asks for an operation and does not know which backend performs it.

- Zowe CLI includes the z/OSMF backend. Plug-ins contribute others through their Imperative configuration.

- A new `defaultBackend` property in `zowe.config.json` selects the backend. It defaults to `zosmf`.

- A new `--profile` option on backend-aware commands accepts a profile of any type that has a backend. The type of the profile selects the backend for that command.

- A backend may leave operations out. A command that needs a missing operation fails with a clear "not implemented" message. It never switches to a different backend on its own.

## User experience

The following configuration makes SSH the default and leaves z/OSMF available:

```json
{
    "defaultBackend": "ssh",
    "profiles": {
        "lpar1": {
            "properties": { "host": "lpar1.example.com" },
            "profiles": {
                "zosmf": { "type": "zosmf", "properties": { "port": 443 } },
                "ssh": { "type": "ssh", "properties": { "privateKey": "~/.ssh/id_ed25519" } }
            }
        }
    },
    "defaults": { "zosmf": "lpar1.zosmf", "ssh": "lpar1.ssh" }
}
```

| Command | Backend used |
| --- | --- |
| `zowe files ls ds "IBMUSER.*"` | SSH, from `defaultBackend` |
| `zowe files ls ds "IBMUSER.*" --profile lpar1.zosmf` | z/OSMF, from the type of the profile |
| `zowe files ls ds "IBMUSER.*" --zosmf-profile lpar1.zosmf` | z/OSMF, so existing scripts keep working |

When a backend cannot do what was asked, the error states what failed and what to do next:

```
The "ssh" backend does not implement this command (operation "mvs.hMigrateDataSet").
To run it through another backend, specify a profile of that type with --profile.
```

```
Backend "ssh" is unavailable. Available backend types: zosmf. Install a plug-in that provides the backend, or change "defaultBackend" in your Zowe client configuration.
```

## Selecting the backend and profile

### The defaultBackend property

- `defaultBackend` is an optional top-level string in `zowe.config.json`, beside `autoStore`.

- Its value is a **profile type**. Using the profile type as the backend name means that a profile identifies its backend without any new property. One consequence is that the FTP backend would be named `zftp`, because that is the profile type of the FTP plug-in.

- When several configuration layers set the property, the highest-priority layer wins. This is how `autoStore` behaves.

- The generated schema lists the installed backends as allowed values, as it does for the profile `type` property.

- The property has no effect on commands that are not backend-aware.

- A project configuration can change the backend, but only to one the user has already installed, and only when the project directory is trusted. Zowe CLI already ignores project configuration from untrusted directories.

### The --profile option

The backend and profile are chosen by the first rule that applies:

1. `--profile` on the command line.
2. `--zosmf-profile` on the command line. Specifying both this and `--profile` is a syntax error.
3. The `ZOWE_OPT_PROFILE` environment variable.
4. The `ZOWE_OPT_ZOSMF_PROFILE` environment variable, or its equivalent for another backend. If several are set, the one for `defaultBackend` is used. If none of them matches `defaultBackend`, the command fails.
5. The default profile for the type named by `defaultBackend`.
6. If there is no such profile, `defaultBackend` is used with connection details from command-line options and prompts.

Further details:

- `--profile` has no short alias. `-p` already means `--pattern`, `--prefix` or `--purge` on several of these commands.

- `--zosmf-profile` is deprecated on backend-aware commands but continues to work.

- `--profile` selects only the backend profile. Commands that also read a `tso` profile keep `--tso-profile`.

- `--profile` may name a parent profile that has no type, such as `lpar1`. Zowe CLI then uses the direct child whose type matches `defaultBackend`, so one name per system works with any backend. If no child matches, or more than one does, the command fails and lists the candidates.

- A profile whose type has no backend, such as `cics`, is rejected with a list of available backends.

- `zowe config secure` already has a `--profile` option with a different meaning. A user who exports `ZOWE_OPT_PROFILE` will also affect that command. This must be documented.

### Connection options

Host, port, user and password apply to every backend, and remain available on the command line. In the first version, properties specific to another backend, such as `privateKey`, can only come from a profile. This keeps the help for a core command the same regardless of which plug-ins are installed, and avoids conflicts between short aliases. The drawback is that a CI job cannot supply an SSH private key through a `ZOWE_OPT_*` variable without a profile.

## The backend interface

### Where it lives

A new SDK package, `@zowe/backend-for-zowe-sdk`, contains the interfaces, the shared error helpers and the z/OSMF backend. Imperative gains only a generic registry, because it should not contain z/OS concepts.

We cannot import the interfaces from `@zowe/zowe-explorer-api`, because that package depends on VS Code. Instead, we copy the method names and signatures without change. A single class can then serve both products, and Zowe Explorer can move to the shared package when it chooses.

### Shape

```typescript
/** Method names and signatures match Zowe Explorer's MainframeInteraction interfaces. */
export interface IBackend {
    readonly mvs?: Partial<IMvsApi>;
    readonly uss?: Partial<IUssApi>;
    readonly jes?: Partial<IJesApi>;
    readonly command?: Partial<ICommandApi>;
    dispose?(): Promise<void>;
}

export interface IBackendContext {
    /** Arguments are already merged from the command line, environment and profile. */
    readonly params: IHandlerParameters;
    readonly profileName?: string;
}

export type BackendConstructor = new (context: IBackendContext) => IBackend;
```

The interfaces return the response types of the existing z/OSMF SDKs, such as `IZosFilesResponse` and `IJob`. Those types show their z/OSMF origin, but they define the `--response-format-json` output that scripts depend on, and the existing Zowe Explorer adapters already produce them.

### Operations that are not implemented

A backend can simply omit an operation. Before a handler receives the backend, Zowe CLI fills each gap with a stub that throws a "not implemented" error. Authors do not have to write stubs, although they may write one to give a more helpful message.

Having Zowe CLI fill the gaps also protects older plug-ins. When a later release adds an operation, a plug-in built before that release reports "not implemented" instead of failing with `undefined is not a function`.

Errors are identified by `errorCode`, not by class. A plug-in may load its own copy of the SDK package, in which case `instanceof` checks would fail.

### Rules for backend authors

1. **Do nothing in the constructor.** Connect or prompt on the first operation. Zowe CLI can then report a missing operation before it asks the user for a password.

2. **Return the documented response shape,** including property names and value types.

3. **Return a `commandResponse` message** wherever the z/OSMF backend does. The command prints this text, so an empty string means the user sees no confirmation.

4. **Throw an `ImperativeError` with a standard `errorCode`:** `404` when a resource is not found and `412` when an etag does not match. Commands depend on both.

5. **Reject options that cannot be honored.** If a user specifies `--volume-serial` and the backend cannot use it, the command must fail. Ignoring the option could act on the wrong data set. Tuning options such as `responseTimeout` may be ignored.

6. **Do not write to the console.** Return data and let the command format it.

7. **Read configuration through the `Config` API,** available as `ImperativeConfig.instance.config`. Zowe CLI and its plug-ins should not create `ProfileInfo` instances. Static `ProfileInfo` methods are acceptable.

A backend that fails while releasing its resources does not fail a command that has already succeeded. The problem is written to the log.

These rules will be backed by a conformance test suite that any backend can run. The need for it is shown under [The zo plug-in](#the-zo-plug-in).

## Changes to Zowe CLI

### Registering a backend

A plug-in adds a `backends` property to its Imperative configuration:

```typescript
const config: IImperativeConfig = {
    name: "zo",
    definitions: [],
    backends: [{ profileType: "ssh", module: `${__dirname}/backend/SshBackend` }],
};
```

The module is loaded only when its backend is selected, so installing a plug-in does not slow down other commands.

Plug-in validation must change. It currently rejects a plug-in that has no commands and no overrides, so a plug-in that supplies only a backend would not load. If two plug-ins register the same type, the second is reported as a plug-in error. `zosmf` cannot be replaced.

Installing or uninstalling a plug-in updates the list of backends in the global schema. If a plug-in is upgraded from a version that had no backend, run `zowe config update-schemas` to refresh the list.

### Command definitions and handlers

A backend-aware command lists the operations it needs. Types in `optional` keep their own option, such as `--zosmf-profile`:

```typescript
profile: { optional: ["zosmf"], backend: { operations: ["mvs.dataSet"] } }
```

Its handler extends a new base class, which creates the backend and disposes of it afterward:

```typescript
export default class DataSetHandler extends BackendBaseHandler {
    public async processWithBackend(params: IHandlerParameters, backend: IResolvedBackend): Promise<IZosFilesResponse> {
        const response = await backend.mvs.dataSet(params.arguments.dataSetName, { /* options as today */ });
        // Output formatting is unchanged
        return response;
    }
}
```

### Profile resolution in Imperative

Several parts of Imperative find a profile by looping over the types in the command definition and reading `<type>-profile` from the arguments. They include option loading, auto-store, `--show-inputs-only` and log censoring. To avoid changing them all, a new resolver runs at the start of command preparation and converts the request into that form. For example, `--profile lpar1.ssh` becomes an `ssh-profile` argument and a command that uses the `ssh` type.

The implementation must handle these points:

- **Load only the selected profile.** Declaring both `zosmf` and `ssh` as optional types would merge their properties, and could send the credentials of one service to the other.

- **Do not apply z/OSMF defaults to other backends.** `--port` has a default of 443. An SSH profile with no port would therefore connect to port 443. On backend-aware commands, the default must come from the backend.

- **Resolve before merging environment variables.** Command preparation merges them into the arguments first, after which rules 1 to 4 above cannot be told apart.

- **Refresh log censoring after resolution.** It is set up before command preparation, when the selected profile is not yet known. Secure properties of the selected profile must be masked.

- **Copy the command definition instead of modifying it.** In daemon mode, a modified definition could affect the next command.

- **Merge the new property explicitly.** `Config.layerMerge` and `ConfigLayers.set` copy known top-level properties only, so `defaultBackend` would otherwise be dropped.

## Which commands become backend-aware

The SSH column describes the adapter that exists today in Zowe Explorer.

| Commands | Operations | SSH today |
| --- | --- | --- |
| List data sets, members, aliases | `dataSet`, `allMembers`, `resolveAlias` | Yes |
| View, download, upload, edit a data set | `getContents`, `putContents`, `uploadFromBuffer` | Yes, without record mode or ranges |
| Create, delete, rename, copy data sets | `createDataSet`, `deleteDataSet`, `renameDataSet`, `copyDataSet` and related | Yes |
| Search data sets | `searchDataSets` | Yes, without regular expressions |
| Recall / migrate data sets | `hRecallDataSet` / `hMigrateDataSet` | Recall only |
| Download all members or matching data sets | `downloadAllMembers`, `dataSetsMatchingPattern` | No |
| List, view, download, upload, create, delete USS files | `fileList`, `getContents`, `putContent`, `create`, `delete` | Yes |
| Upload or download USS directories | `uploadDirectory`, `downloadDirectory` | No |
| List, view, submit, cancel, delete jobs | `getJobsByParameters`, `getJob`, `submitJcl`, `cancelJob` and related | Yes, but few job fields |
| Download all spool output | `downloadSpoolContent` | No |
| Hold and release jobs | New operation, not in the Zowe Explorer interfaces | SDK support exists |
| Issue console and TSO commands | `issueMvsCommand`, `issueTsoCommandWithParms` | Yes |

Bulk downloads and uploads can be built from single-item operations. If a backend omits the bulk operation, Zowe CLI should perform it one item at a time.

These commands remain z/OSMF only at first: `provisioning`, `workflows`, `zosmf`, TSO address space management, console response collection, z/OS file systems, IDCAMS, cross-LPAR copy and `zos-logs`. They keep `--zosmf-profile` and do not gain `--profile`. `zos-uss issue ssh` continues to use an `ssh` profile.

## The zo plug-in

Most of the SSH backend already exists. The `zowex-for-zowe-explorer` package in the Zowe Explorer repository has `SshMvsApi`, `SshUssApi`, `SshJesApi` and `SshCommandApi` classes that implement the Zowe Explorer interfaces using the zo SDK. We propose moving them into the zo repository, where both products can use them. Their VS Code dependencies are mostly confined to connection handling in `SshCommonApi`, plus some notifications in `SshMvsApi`. The CLI version would use the password fallback logic from the plug-in's current `SshBaseHandler`.

The adapters are not ready to use without change. They were written for a graphical client, and reading them against the CLI handlers shows several mismatches:

| Adapter behavior | Effect on the CLI |
| --- | --- |
| `putContents` returns an object. z/OSMF returns an array with one entry per file. | `upload file-to-data-set` fails with a `TypeError` after the upload succeeds. |
| An etag mismatch throws a plain `Error` with no `errorCode`. | `edit` does not offer to resolve the conflict. |
| `commandResponse` is empty for most data set and USS operations. | Create, delete and rename succeed without printing anything. |
| `dataSet` ignores `volume`, `maxLength` and `start`. | `--max-length 5` returns every data set. |
| `lrecl` and similar attributes are numbers. z/OSMF returns strings. | JSON output differs between backends. |
| Job lists contain only the ID, name, status and return code. | JSON output lacks `owner`, `class` and other fields. |

Some zo commands have no core equivalent: server install and uninstall, `config setup`, certificates and key rings, `chmod`, `chown`, `chtag` and viewing the system log. Because the SSH backend needs its server installed on z/OS, the plug-in cannot drop its command group completely. We recommend that it keep a small group for these commands and remove those that duplicate core commands.

## Alternatives considered

- **Use the zo SDK types as the common interface.** They are cleaner than the z/OSMF types. However, this would change JSON output for every existing user, and would require new adapters for z/OSMF and FTP.

- **Let plug-ins replace whole command handlers.** This needs less design, but each plug-in would reimplement output formatting and prompts, and commands would gradually behave differently.

- **Fall back to z/OSMF when an operation is missing.** This is convenient, but a command could silently use a different network path, set of credentials or system than the user chose.

## Delivery plan

1. **Prove the design with one command group.** Build the registry, resolver and z/OSMF backend, and convert only `zos-files list`, which covers data sets, members, aliases, USS files and file systems. Add an SSH backend in zo for the same commands. It leaves out `list file-system`, because zo cannot list file systems, so that command shows how a missing operation is reported.
2. **Convert the remaining commands.** Move `zos-files`, `zos-jobs`, and the console and TSO issue commands, with the conformance suite running against z/OSMF.
3. **Complete the SSH backend.** Move the adapters to zo and correct them until they pass the conformance suite.
4. **Release with Zowe V4.** Remove the duplicate zo commands and publish a guide for backend authors.

Existing unit and system tests for converted commands should pass without changes to expected output. This is our main evidence that z/OSMF users are unaffected.

## Open questions

1. **Can steps 1 and 2 ship in 8.x?** The CLI changes are additive while `defaultBackend` is unset. Only removing the zo commands is breaking. *Recommendation: ship them in 8.x as experimental, to get feedback before V4.*

2. **Where do zo-only commands belong?** Certificate commands might suit a core group that z/OSMF does not implement. *Recommendation: leave them in the plug-in for now.*

3. **Should daemon mode keep SSH connections open between commands?** This could make repeated commands much faster, but it needs rules for expiry and credential changes. *Recommendation: consider it after V4.*
