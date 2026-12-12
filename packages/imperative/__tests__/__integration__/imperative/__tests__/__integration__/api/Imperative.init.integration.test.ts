/*
* This program and the accompanying materials are made available under the terms of the
* Eclipse Public License v2.0 which accompanies this distribution, and is available at
* https://www.eclipse.org/legal/epl-v20.html
*
* SPDX-License-Identifier: EPL-2.0
*
* Copyright Contributors to the Zowe Project.
*
*/

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os = require("os");
import { join } from "path";
import { Imperative } from "../../../../../../src/imperative/src/Imperative";

describe("Imperative initialization diagnostics", () => {
    it("writes runtime details but no command arguments when configuration cannot be loaded", async () => {
        const home = mkdtempSync(join(os.tmpdir(), "imperative-init-"));
        const homedir = jest.spyOn(os, "homedir").mockReturnValue(home);
        const originalArgv = process.argv;
        try {
            const configPath = join(home, "invalid.json");
            writeFileSync(configPath, "{");
            process.argv = [process.execPath, "cli-entry-241a", "command-241b", "--password=operand-241c",
                "-p=operand-241d", "--kp=operand-241e", "--password", "operand-241f", "--", "positional-242a"];

            await expect(Imperative.init({ configurationModule: configPath })).rejects.toThrow("specified configuration module");

            const dump = readFileSync(join(home, "imperative_debug.log"), "utf8");
            expect(dump).toContain(`Platform: '${os.platform()}', Architecture: '${os.arch()}'`);
            expect(dump).toContain(process.versions.node);
            expect(dump).not.toMatch(/Process\.argv|cli-entry-241a|command-241b|--password|-p=|--kp|operand-24|positional-242a/i);
        } finally {
            process.argv = originalArgv;
            homedir.mockRestore();
            rmSync(home, { recursive: true, force: true });
        }
    });
});
