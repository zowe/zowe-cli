module.exports = {
    branches: [
        {
            name: "master",
            level: "minor",
        },
        {
            name: "zowe-v?-lts",
            level: "patch"
        }
    ],
    plugins: [
        ["@octorelease/changelog", {
            "displayNames": {
                "cli": "Zowe CLI",
                "core": "Core SDK",
                "imperative": "Imperative",
                "zosconsole": "z/OS Console SDK",
                "zosfiles": "z/OS Files SDK",
                "zosjobs": "z/OS Jobs SDK",
                "backend": "Backend SDK",
                "zoslogs": "z/OS Logs SDK",
                "provisioning": "Provisioning SDK",
                "secrets": "Secrets SDK",
                "zostso": "z/OS TSO SDK",
                "zosuss": "z/OS USS SDK",
                "workflows": "Workflows SDK",
                "zosmf": "z/OSMF SDK",
                "cli-test-utils": "CLI Test Utils"
            }
        }],
        ["@octorelease/lerna", {
            aliasTags: {
                "latest": ["zowe-v3-lts"]
            },
            publishRegistry: "https://zowe.jfrog.io/zowe/api/npm/npm-local-release/",
            smokeTest: true
        }],
        ["@octorelease/github", {
            checkPrLabels: true,
            publishRelease: true,
            skipLabelPrompt: ["dependencies"]
        }],
        "@octorelease/git"
    ]
};
