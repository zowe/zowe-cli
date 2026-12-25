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

import { Config } from "../../config/src/Config";
import { BackendResolver } from "../src/BackendResolver";
import { CommandPreparer } from "../src/CommandPreparer";
import { ICommandDefinition } from "../src/doc/ICommandDefinition";

const backends = ["first", "remote-shell"].map(profileType => ({ profileType, module: profileType }));
const definition: ICommandDefinition = {
    name: "list", description: "List", type: "command", handler: "list",
    profile: { optional: ["tso", "first", "base"], backend: { operations: ["mvs.dataSet"] } }
};
const properties = {
    defaultBackend: "remote-shell",
    defaults: { first: "local", "remote-shell": "host.shell" },
    profiles: {
        local: { type: "first" },
        other: { type: "tso" },
        host: { profiles: { shell: { type: "remote-shell" }, api: { type: "first" } } },
        ambiguous: { profiles: { a: { type: "remote-shell" }, b: { type: "remote-shell" } } },
        nested: { profiles: { child: { profiles: { grandchild: { type: "remote-shell" } } } } }
    }
};
const config = { exists: true, properties } as unknown as Config;
const resolve = (cli = {}, env = {}, cfg = config) =>
    BackendResolver.resolve(definition, { _: [], $0: "test", ...cli }, env, cfg, backends);

describe("BackendResolver", () => {
    it("adds an alias-free selector alongside only the declared typed options", () => {
        const options = CommandPreparer.prepare(definition).options;
        expect(options).toContainEqual(expect.objectContaining({
            name: "profile", aliases: [], group: "Profile Options", type: "string",
            description: expect.stringMatching(/any type.*type selects the backend/)
        }));
        expect(options.map(opt => opt.name)).toEqual(expect.arrayContaining(["tso-profile", "first-profile", "base-profile"]));
        expect(options.map(opt => opt.name)).not.toContain("remote-shell-profile");
    });

    it("selects a named profile over environment values and clears competing keys", () => {
        const env = { profile: "local", "first-profile": "local", firstProfile: "local", "first-p": "local", firstP: "local" };
        const { backend, args, profile } = resolve({ profile: "host.shell", "tso-profile": "other" }, env);
        expect(backend).toEqual({ profileType: "remote-shell", profileName: "host.shell" });
        expect(args).toEqual({
            _: [], $0: "test", profile: "host.shell", "remote-shell-profile": "host.shell",
            remoteShellProfile: "host.shell", "tso-profile": "other"
        });
        expect(profile.optional).toEqual(["remote-shell", "tso", "base"]);
        expect(definition.profile.optional).toEqual(["tso", "first", "base"]);
    });

    it("keeps required status and removes all other backend entries", () => {
        const command = { ...definition, profile: { ...definition.profile, required: ["extra", "first", "remote-shell"] } };
        const result = BackendResolver.resolve(command, { _: [], $0: "", profile: "local" }, {}, config, backends);
        expect(result.profile).toEqual({
            backend: definition.profile.backend, required: ["first", "extra"], optional: ["tso", "base"]
        });
    });

    it("honors a typed CLI option even for a missing profile and ignores environment selectors", () => {
        const result = resolve({ firstProfile: "missing" }, { profile: "unknown", remoteShellProfile: "host.shell" });
        expect(result.backend).toEqual({ profileType: "first", profileName: "missing" });
        expect(result.args["first-profile"]).toBe("missing");
        expect(result.args.profile).toBeUndefined();
        expect(result.args.remoteShellProfile).toBeUndefined();
    });

    it.each([
        { profile: "local", "remote-shell-profile": "host.shell" },
        { profile: "local", firstProfile: "local" },
        { "first-profile": "local", remoteShellProfile: "host.shell" }
    ])("rejects competing command-line selectors %j", cli => {
        expect(() => resolve(cli)).toThrow(expect.objectContaining({ errorCode: "BACKEND_PROFILE_INVALID" }));
    });

    it("prefers the generic environment selector over a typed environment selector", () => {
        expect(resolve({}, { profile: "local", remoteShellProfile: "host.shell" }).backend)
            .toEqual({ profileType: "first", profileName: "local" });
    });

    it("prefers a typed environment selector over config defaults", () => {
        expect(resolve({}, { "first-profile": "chosen" }).backend).toEqual({ profileType: "first", profileName: "chosen" });
    });

    it("uses the configured default backend and its own default profile", () => {
        expect(resolve().backend).toEqual({ profileType: "remote-shell", profileName: "host.shell" });
        // Same as other commands: a default profile is loaded, but it is not presented as an argument
        expect(resolve().args).toEqual({ _: [], $0: "test" });
    });

    it("uses the configured backend without falling back to another type's default profile", () => {
        const cfg = { ...config, properties: { ...properties, defaults: { first: "local" } } } as unknown as Config;
        expect(resolve({}, {}, cfg).backend).toEqual({ profileType: "remote-shell" });
    });

    it("resolves type-prefixed names for typed options but not for config defaults", () => {
        const cfg = { properties: {
            defaultBackend: "first", defaults: { first: "old" }, profiles: { first_old: { type: "first" } }
        } } as unknown as Config;
        const typed = resolve({ "first-profile": "old" }, {}, cfg);
        expect(typed.backend).toEqual({ profileType: "first", profileName: "first_old" });
        expect(typed.args).toMatchObject({ "first-profile": "first_old", firstProfile: "first_old" });
        expect(resolve({}, {}, cfg).backend).toEqual({ profileType: "first" });
        expect(resolve({}, {}, cfg).args).toEqual({ _: [], $0: "test" });
    });

    it("prefers the default backend when the environment names profiles for several", () => {
        const env = { "first-profile": "local", "remote-shell-profile": "host.shell" };
        expect(resolve({}, env).backend).toEqual({ profileType: "remote-shell", profileName: "host.shell" });
        const cfg = { properties: { ...properties, defaultBackend: "unknown" } } as unknown as Config;
        expect(() => resolve({}, env, cfg)).toThrow(expect.objectContaining({
            errorCode: "BACKEND_PROFILE_INVALID", message: expect.stringMatching(/first, remote-shell/)
        }));
    });

    it("treats an empty generic environment selector as unset", () => {
        expect(resolve({}, { profile: "" })).toMatchObject({ backend: { profileName: "host.shell" }, args: { _: [] } });
        expect(resolve({}, { profile: "" }).args.profile).toBeUndefined();
        expect(() => resolve({ profile: "" })).toThrow(expect.objectContaining({ errorCode: "BACKEND_PROFILE_INVALID" }));
    });

    it("reports when no backend is registered", () => {
        expect(() => BackendResolver.resolve(definition, { _: [], $0: "" }, {}, null)).toThrow(/^No backend is available/);
    });

    it.each([null, { exists: false } as Config])("uses the first registration without config %j", cfg => {
        expect(resolve({}, {}, cfg).backend).toEqual({ profileType: "first" });
        expect(() => resolve({ profile: "local" }, {}, cfg)).toThrow(expect.objectContaining({ errorCode: "BACKEND_PROFILE_INVALID" }));
    });

    it("resolves a parent to its only matching direct child", () => {
        expect(resolve({ profile: "host" }).backend).toEqual({ profileType: "remote-shell", profileName: "host.shell" });
        const cfg = { properties: { ...properties, defaultBackend: undefined } } as unknown as Config;
        expect(resolve({ profile: "host" }, {}, cfg).args.firstProfile).toBe("host.api");
        expect(resolve({}, {}, cfg).backend.profileName).toBe("local");
    });

    it.each([
        ["nested", /nested.child/], ["ambiguous", /ambiguous.a.*ambiguous.b/],
        ["other", /tso/], ["missing", /does not exist/], ["host.missing", /does not exist/]
    ] as const)("rejects invalid profile %s with candidates and available types", (profile, reason) => {
        const run = () => resolve({ profile });
        expect(run).toThrow(expect.objectContaining({ errorCode: "BACKEND_PROFILE_INVALID" }));
        expect(run).toThrow(reason);
        expect(run).toThrow(/first, remote-shell/);
    });

    it("checks unavailable defaults only after all explicit sources", () => {
        const cfg = { properties: { ...properties, defaultBackend: "unknown" } } as unknown as Config;
        expect(() => resolve({}, {}, cfg)).toThrow(expect.objectContaining({
            errorCode: "BACKEND_NOT_AVAILABLE", message: expect.stringMatching(/unknown.*first, remote-shell/)
        }));
        for (const selector of [{ profile: "local" }, { firstProfile: "local" }]) {
            expect(resolve(selector, {}, cfg).backend.profileType).toBe("first");
            expect(resolve({}, selector, cfg).backend.profileType).toBe("first");
        }
    });
});
