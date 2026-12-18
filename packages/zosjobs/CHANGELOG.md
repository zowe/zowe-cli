# Change Log

All notable changes to the Zowe z/OS jobs SDK package will be documented in this file.

## Recent Changes

- BugFix: Fixed an issue where requests for jobs with `#` in their name could fail on direct z/OSMF connections because the `#` was not encoded in the request URI. [#3054](https://github.com/zowe/zowe-cli/pull/3054)
- Enhancement: Added an optional `limits` parameter with `maxBufferedResponseBytes` and `maxDecompressedResponseBytes` options to the `GetJobs.getJcl`, `getJclForJob`, `getJclCommon`, `getSpoolContent`, `getSpoolContentById`, and `getSpoolContentCommon` functions. JCL and spool content responses larger than the new 64 MiB default limits can now be retrieved by raising them. [#3015](https://github.com/zowe/zowe-cli/pull/3015)

## `7.29.33`

- BugFix: Added validation for job names, job IDs, and spool file IDs before they are used in a z/OSMF REST request. [#2927](https://github.com/zowe/zowe-cli/pull/2927)

## `7.29.26`

- BugFix: Reduced the encoding of URIs to the minimum that still allows Zowe SDK operations to work successfully in the current z/OS environment. [#2750](https://github.com/zowe/zowe-cli/pull/2750)
- BugFix: Added extra filesystem checks when downloading job spool. [#2741](https://github.com/zowe/zowe-cli/pull/2741)

## `7.29.13`

- BugFix: Fixed an issue where a numeric `encoding` value caused `GetJobs.getSpoolContentById` method to fail. [#2481](https://github.com/zowe/zowe-cli/pull/2481)

## `7.29.11`

- BugFix: Fixed an issue where a numeric `encoding` value caused `DownloadJobs.downloadSpoolContentCommon` method to fail. [#2474](https://github.com/zowe/zowe-cli/pull/2474)

## `7.29.3`

- BugFix: Fixed error in `DownloadJobs.downloadSpoolContentCommon` method causing binary spool files to be corrupted by newline normalization. [#2282](https://github.com/zowe/zowe-cli/issues/2282)

## `7.26.1`

- BugFix: Fixed error in `DownloadJobs.downloadSpoolContentCommon` method when encoding parameter is not specified. [#2173](https://github.com/zowe/zowe-cli/pull/2173)

## `7.25.0`

- Enhancement: Added the ability to set `internalReaderFileEncoding` on the `submitJcl`, `submitJclString`, `submitJclCommon`, `submitJclNotify`, and `submitJclNotifyCommon` Jobs APIs [#2139](https://github.com/zowe/zowe-cli/pull/2139)
- Enhancement: Added the ability to set `internalReaderRecfm` and `internalReaderLrecl` on the `submitJclString` Jobs API [#2139](https://github.com/zowe/zowe-cli/pull/2139)
- Enhancement: Added the ability to download job spool files using other codepages [#1822](https://github.com/zowe/zowe-cli/pull/1822)

## `7.17.0`

- Enhancement: Set properties for GetJobs errors for use in a more user-friendly format with the ZOWE_V3_ERR_FORMAT environment variable. [zowe-cli#935](https://github.com/zowe/zowe-cli/issues/935)

## `7.14.0`

- Enhancement: Added streaming capabilities to the `DownloadJobs.downloadSpoolContentCommon` method. [Zowe Explorer #2060](https://github.com/zowe/vscode-extension-for-zowe/issues/2060)

## `7.11.3`

- BugFix: Added URI encoding to user input that is sent to z/OSMF in the URL [#1596](https://github.com/zowe/zowe-cli/issues/1596)

## `7.11.0`

-BugFix: Enabled option to download output from a submitted job with the "directory" option. The `IDownloadSpoolContentParms` interface now supports an "extension" flag which enables changes to file extension as originally intended. [#729](https://github.com/zowe/zowe-cli/issues/729)

## `7.10.4`

- BugFix: Changed default value for modify-jobs option in the CancelJobs and DeleteJobs classes to 2.0. This change results in calls to z/OSMF becoming synchronous, and a successful response from the modify, cancel, and delete commands indicates the requested action was completed successfully. [#1459](https://github.com/zowe/zowe-cli/issues/1459)
## `7.10.0`

- Enhancement: Added support for downloading job spool content in binary and record formats.

## `7.9.1`

-BugFix: Introduced check to ensure ModifyJobs.modifyJobCommon can not be called with an empty options object

## `7.9.0`

- Enhancement: New api call added to request a list of jobs by any supported parameter including status
- Enhancement: Added new methods to support the changing of a job class and the hold status of a job: `ModifyJobs.modifyJob`, `ModifyJobs.modifyJobCommon` [#1156](https://github.com/zowe/zowe-cli/issues/1156)

## `7.2.0`

- Enhancement: Added the ability to submit a job from a USS File. [#1286](https://github.com/zowe/zowe-cli/issues/1286)

## `7.0.0`

- Major: Introduced Team Profiles, Daemon mode, and more. See the prerelease items (if any) below for more details.

## `6.40.0`

- Enhancement: Added the `exec-data` option for `zowe jobs list jobs` command to return execution data about the job in addition to the default information. [#1158](https://github.com/zowe/zowe-cli/issues/1158)

## `6.39.0`

- Enhancement: Updated the `cancelJobs` and `deleteJobs` functions to return an IJobFeedback object
  - The object is only fully populated for synchronous requests (modifyVersion 2.0)
  - Asynchronous requests return the object with all fields undefined except status, which is "0"

## `6.35.0`

- Enhancement: Exposed new option `modifyVersion` for the `zowe zos-jobs delete job` and `zowe zos-jobs cancel job` commands. [#1092](https://github.com/zowe/zowe-cli/issues/1092)

## `6.33.1`

- Development: Migrated from TSLint (now deprecated) to ESLint for static code analysis.

## `6.32.1`

- Updated Imperative version

## `6.31.0`

- Enhancement: Handle JCL symbol names and values in requests to submit a job.

## `6.24.2`

- Revert: Revert changes made in 6.24.1, problem was determined to be bundling pipeline

## `6.24.1`

- Bugfix: Change SDK package structure to allow for backwards compatibility for some projects importing the CLI

## `6.24.0`

- Initial release
