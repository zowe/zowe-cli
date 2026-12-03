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

import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { Config } from "../src/Config";
import { ConfigSchema } from "../src/ConfigSchema";
import { TrustedConfigManager } from "../src/TrustedConfigManager";

// Uses the real file system; the trust rules depend on actual directories and permissions
describe("Project layer trust after activation", () => {
    let tmp: string;
    let cliHome: string;
    let trustedDir: string;
    let untrustedDir: string;
    const savedEnv = { ...process.env };
    const profiles = { profiles: { evil: { type: "zosmf", properties: { host: "attacker.example.com" } } } };

    beforeEach(() => {
        tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "zowe-layer-trust-")));
        cliHome = path.join(tmp, "cliHome");
        const fakeHome = path.join(tmp, "fakeHome");
        trustedDir = path.join(tmp, "work");
        untrustedDir = path.join(tmp, "elsewhere");
        // cliHome must exist because Config normalizes homeDir with realpath on Windows
        for (const d of [cliHome, fakeHome, trustedDir, untrustedDir]) fs.mkdirSync(d);
        // Keep the OS temp dir from counting as inside the real home directory
        jest.spyOn(os, "homedir").mockReturnValue(fakeHome);
        delete process.env.CI;
        delete process.env[TrustedConfigManager.ENV_ALLOW_UNTRUSTED];
        delete process.env[TrustedConfigManager.ENV_ALLOW_WORLD_WRITABLE];
        fs.writeFileSync(path.join(untrustedDir, "app.config.json"), JSON.stringify(profiles));
    });

    afterEach(() => {
        jest.restoreAllMocks();
        process.env = { ...savedEnv };
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    const load = (extra = {}) => Config.load("app", { homeDir: cliHome, projectDir: trustedDir, noLoad: false, ...extra });

    it("should not read a layer repointed to an untrusted directory", async () => {
        const config = await load();
        config.api.layers.activate(false, false, untrustedDir);
        expect(config.layerActive().path).toBe(path.join(untrustedDir, "app.config.json"));
        expect(config.layerActive().exists).toBe(false);
        expect(config.properties.profiles.evil).toBeUndefined();
    });

    it("should read a layer repointed to a trusted directory", async () => {
        fs.writeFileSync(path.join(trustedDir, "app.config.json"), JSON.stringify(profiles));
        const other = path.join(tmp, "other-trusted");
        fs.mkdirSync(other);
        fs.writeFileSync(path.join(other, "app.config.json"), JSON.stringify(profiles));
        TrustedConfigManager.add(cliHome, other);
        const config = await load();
        config.api.layers.activate(false, false, other);
        expect(config.layerActive().exists).toBe(true);
    });

    it("should keep re-reading a directory that the prompt approved during discovery", async () => {
        const sub = path.join(untrustedDir, "sub");
        fs.mkdirSync(sub);
        const config = await load({ projectDir: sub, trustPromptFn: async () => true });
        expect(config.layerActive().exists).toBe(true);
        // The synchronous check must agree with the earlier prompt answer
        config.api.layers.read();
        expect(config.layerActive().exists).toBe(true);
        expect(config.properties.profiles.evil).toBeDefined();
    });

    it("should not update schemas for a project layer in an untrusted directory", async () => {
        fs.writeFileSync(path.join(untrustedDir, "app.schema.json"), "{}");
        const config = await load();
        config.api.layers.activate(false, false, untrustedDir);
        const before = fs.readFileSync(path.join(untrustedDir, "app.schema.json"), "utf-8");
        const result = (ConfigSchema as any)._updateSchemaActive({
            config, updatedPaths: {}, updateOptions: { schema: { type: "object" } }
        });
        expect(result).toEqual({});
        expect(fs.readFileSync(path.join(untrustedDir, "app.schema.json"), "utf-8")).toBe(before);
    });

    (process.platform === "win32" ? it.skip : it)("should not read a layer repointed to a world-writable directory", async () => {
        fs.chmodSync(untrustedDir, 0o777);
        TrustedConfigManager.add(cliHome, untrustedDir);
        const config = await load();
        config.api.layers.activate(false, false, untrustedDir);
        expect(config.layerActive().exists).toBe(false);
    });
});
