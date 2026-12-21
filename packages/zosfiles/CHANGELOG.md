# Change Log

All notable changes to the Zowe z/OS files SDK package will be documented in this file.

## Recent Changes

- BugFix: Fixed an issue where requests for data sets, members, and USS files with `#` in their name could fail on direct z/OSMF connections because the `#` was not encoded in the request URI. [#3054](https://github.com/zowe/zowe-cli/pull/3054)
- BugFix: Fixed an issue where data set names with only one qualifier would be rejected by the `ZosFilesUtils.validateDSN` method. [#3014](https://github.com/zowe/zowe-cli/pull/3014)
- BugFix: Added check in `ZosFilesUtils` class's `getDirsFromDataSet` to ensure data set names are valid. [#3008](https://github.com/zowe/zowe-cli/pull/3008)
- Enhancement: Added the `maxDecompressedResponseBytes` option to the `IDownloadSingleOptions` and `IDownloadOptions` interfaces to override the new 8 GiB limit on the decompressed size of a data set or USS file download. Exceeding the limit fails the download and leaves the output incomplete. [#3015](https://github.com/zowe/zowe-cli/pull/3015)
- Enhancement: Added the `maxBufferedResponseBytes` option to the `IGetOptions`, `IDownloadSingleOptions`, and `IDownloadOptions` interfaces. The `Get.dataSet` and `Get.USSFile` functions, which hold the whole content in memory, now fail with an error if it exceeds this limit, which defaults to 64 MiB; increase the limit to view larger content. For downloads it limits buffered HTTP error bodies. [#3015](https://github.com/zowe/zowe-cli/pull/3015)
- Enhancement: Added both response size limits to the v2 `IOptionsFullResponse` interface for full-response requests. [#3015](https://github.com/zowe/zowe-cli/pull/3015)

## `7.29.37`

- BugFix: Updated the `minimatch` dependency for technical currency. [#3004](https://github.com/zowe/zowe-cli/pull/3004)

## `7.29.33`

- BugFix: Added methods to `ZosFilesUtils` class to validate data set names, member names, and fully qualified data set names. [#2923](https://github.com/zowe/zowe-cli/pull/2923)
- BugFix: Added validation for data set names to the `Delete` class's `vsam` function. [#2923](https://github.com/zowe/zowe-cli/pull/2923)
- BugFix: Added more validation for `Create` class's `vsam` function. [#2923](https://github.com/zowe/zowe-cli/pull/2923)

## `7.29.26`

- BugFix: Reduced the encoding of URIs to the minimum that still allows Zowe SDK operations to work successfully in the current z/OS environment. [#2750](https://github.com/zowe/zowe-cli/pull/2750)
- BugFix: Added extra filesystem checks when downloading data sets and USS files. [#2741](https://github.com/zowe/zowe-cli/pull/2741)

## `7.29.23`

- BugFix: Updated the `tar`, `minimatch`, `flatted`, and `underscore` dependencies to resolve technical currency. [#2701](https://github.com/zowe/zowe-cli/pull/2701)

## `7.29.15`

- BugFix: Updated the `minimatch`, `tmp`, and `form-data` dependencies for technical currency. [#2607](https://github.com/zowe/zowe-cli/pull/2607)

## `7.29.6`

- BugFix: Resolved issue where special characters could be corrupted when downloading a large file. [#2362](https://github.com/zowe/zowe-cli/pull/2362)

## `7.29.5`

- BugFix: Added support for the `--encoding` flag to the `zowe upload dir-to-uss` to allow for encoding uploaded directories for command group consistency. [#2356](https://github.com/zowe/zowe-cli/pull/2356)

## `7.29.3`

- BugFix: Fixed an issue with the `List.dataSetsMatchingPattern` method where migrated data sets could break fetching attributes for other data sets. [#2285](https://github.com/zowe/zowe-cli/issues/2285)

## `7.28.3`

- BugFix: Refactored code to reduce the use of deprecated functions to prepare for upcoming Node.js 22 support. [#2191](https://github.com/zowe/zowe-cli/issues/2191)

## `7.26.1`

- BugFix: Fixed `Get.dataSet` and `Get.USSFile` methods so that they return an empty buffer instead of null for empty files. [#2173](https://github.com/zowe/zowe-cli/pull/2173)

## `7.26.0`

- BugFix: Fixed error where `Get.dataSet` and `Get.USSFile` methods could silently fail when downloading large data sets or files. [#2167](https://github.com/zowe/zowe-cli/pull/2167)

## `7.24.0`

- BugFix: Fixed error that could occur when listing data set members that contain control characters in the name. [#2104](https://github.com/zowe/zowe-cli/pull/2104)

## `7.23.7`

- BugFix: Fixed `Upload.bufferToUssFile` not normalizing new lines when uploading plain text. [#2091](https://github.com/zowe/zowe-cli/pull/2091)

## `7.21.3`

- BugFix: Corrects the behavior of `Create.dataSetLike` so that the new data set is always defined with the correct block size [#2610](https://github.com/zowe/vscode-extension-for-zowe/issues/2610)

## `7.20.0`

- Enhancement: Adds `ZosFilesUtils.getDataSetFromName` to create an IDataSet from a dataset name [#1696](https://github.com/zowe/zowe-cli/issues/1696)

## `7.18.9`

- BugFix: Fix behavior where a specified directory was being lowercased on non-PDS datasets when downloading all datasets [#1722](https://github.com/zowe/zowe-cli/issues/1722)

## `7.18.8`

- Enhancement: Patch that adds invalidFileName to ZosFilesMessages

## `7.18.0`

- BugFix: Fixed error when listing data set members that include double quote in the name.

## `7.17.0`

- Enhancement: Added streaming capabilities to the `Download.dataSet` and `Download.ussFile` methods.
- BugFix: Fixed `Get.USSFile` API not respecting USS file tags.

## `7.16.6`

- BugFix: Fixed error when listing data set members that include backslash in the name.

## `7.16.5`

- BugFix: Fixed `Create.dataset` failing when `CreateDataSetTypeEnum.DATA_SET_BLANK` is passed but no other options are specified.
- BugFix: Added check for invalid block size when creating a sequential data set using the `Create.dataset` SDK method. [#1439](https://github.com/zowe/zowe-cli/issues/1439)
- BugFix: Added the ability to list all data set members when some members have invalid names.
- BugFix: Removed extra calls to list datasets matching patterns if authentication to z/OSMF fails.

## `7.16.4`

- BugFix: Fixed `secondary` option being specified on `BLANK` type datasets [#1595](https://github.com/zowe/zowe-cli/issues/1595)

## `7.16.1`

- BugFix: Fixed `binary` option ignored by `Download.ussDir` and `Upload.dirToUSSDir` when ".zosattributes" file is used.
- BugFix: Fixed `includeHidden` option ignored by `Upload.dirToUSSDir`.

## `7.15.0`

- Enhancement: Added `Copy.dataSetCrossLPAR` method to support copying a dataset or members from one LPAR to another.
- BugFix: Correct improper overwrite error with PDS member to PDS member copy.

## `7.12.0`

- BugFix: Fixed encoding option for `Get.USSFile` SDK method [#1495](https://github.com/zowe/zowe-cli/issues/1495)

## `7.11.2`

- BugFix: Added URI encoding to user input that is sent to z/OSMF in the URL

## `7.11.1`

- BugFix: Added missing RECFM values documented by IBM as valid RECFM values so that an end user does not received invalid RECFM error message while trying to create a dataset. [#1639](https://github.com/zowe/zowe-cli/issues/1639)

## `7.7.0`

- Enhancement: Add options to `Get.dataSet` to get a range value of `SSS-EEE` or `SSS,NNN`.

## `7.6.2`

- BugFix: Updated `minimatch` dependency for technical currency.
- BugFix: Added to the description of Create.ts `cmdType`. [#48](https://github.com/zowe/zowe-cli/issues/48)
- BugFix: Modified the progress bar for USS file uploads to increase readibility. [#451](https://github.com/zowe/zowe-cli/issues/451)

## `7.6.0`

- Enhancement: Updated the `List.fileList` method to support z/OSMF filter parameters such as "mtime" and "name".
- Enhancement: Added `Download.ussDir` method to download the contents of a USS directory.
- Enhancement: Updated the `Upload.streamToUssFile` method to "chtag" files after uploading them.

## `7.4.2`

- BugFix: Added errorMessage property to `IZosFilesResponse` to provide more specific error messages.

## `7.3.0`

- Enhancement: Added `Download.dataSetsMatchingPattern` method to download all data sets that match a DSLEVEL pattern.

## `7.0.0`

- Major: Introduced Team Profiles, Daemon mode, and more. See the prerelease items (if any) below for more details.

## `7.0.0-next.202204111828`

- Enhancement: Added check for USS tags to `Download.ussFile` method to automatically detect file encoding. [#740](https://github.com/zowe/zowe-cli/issues/740)
- **Breaking:** Changed type of `encoding` property on `IOptions` interface from number to string.

## `7.0.0-next.202203282106`

- Enhancement: Added support for `record` data type on dataset upload, download, and get APIs.

## `7.0.0-next.202112142155`

- Breaking: Removed deprecated methods:
  - bufferToUSSFile -> buffertoUssFile
  - streamToUSSFile -> streamToUssFile
  - fileToUSSFile -> fileToUssFile

## `6.33.1`

- Development: Migrated from TSLint (now deprecated) to ESLint for static code analysis.

## `6.32.1`

- Updated Imperative version

## `6.32.0`

- BugFix: Fixed the volser/volume option of `IListOptions` being ignored by the `List.dataset` method.

## `6.31.1`

- Bugfix: Ensured that the `like` field will always be added to all allocate like requests regardless of whether the `options` parameter is defined or not. [#1017](https://github.com/zowe/zowe-cli/pull/1017)

## `6.29.0`

- Enhancement: Added a standard data set template with no parameters set.

## `6.28.0`

- Enhancement: Added "Accept-Encoding: gzip" header to all z/OSMF requests

## `6.27.0`

- Enhancement: Added a `like` option to the `zowe zos-files create data-set` command. Use this option to like datasets. Here the arguments were added for the same. [#771](https://github.com/zowe/zowe-cli/issues/771)

## `6.24.4`

- Bugfix: Removed unnecessary dependency on zosuss SDK.

## `6.24.2`

- Revert: Revert changes made in 6.24.1, problem was determined to be bundling pipeline

## `6.24.1`

- Bugfix: Change SDK package structure to allow for backwards compatibility for some projects importing the CLI

## `6.24.0`

- Initial release
