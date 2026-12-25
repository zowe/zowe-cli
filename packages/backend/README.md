# @zowe/backend-for-zowe-sdk

Zowe CLI commands use this SDK to access mainframe operations through a selected profile type.
Register a module with a default export implementing BackendConstructor. Implement only the
operations you support, connect on first use, and release resources in dispose().
BackendLoader.load(params) checks the command requirements before returning a backend.

The built-in z/OSMF backend supports mvs.dataSet. Import checkDataSet from
`@zowe/backend-for-zowe-sdk/lib/test-helpers` to check a backend against a fake listing.
