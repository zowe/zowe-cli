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

import { Censor } from "../../censor";
import { Config } from "../../config";
import { ConfigConstants } from "../../config/src/ConfigConstants";
import { ImperativeConfig } from "../../utilities/src/ImperativeConfig";
import { CommandPreparer } from "../src/CommandPreparer";
import { CommandProcessor } from "../src/CommandProcessor";
import { ICommandDefinition } from "../src/doc/ICommandDefinition";
import TestCmdHandler from "./__model__/TestCmdHandler";

jest.mock("../../utilities/src/ImperativeConfig");

describe("CommandProcessor backend selection", () => {
    const handler = __dirname + "/__model__/TestCmdHandler";
    const definition = CommandPreparer.prepare({
        name: "list", description: "List", type: "command", handler,
        profile: { optional: ["first"], backend: { operations: ["mvs.dataSet"] } },
        options: [
            { name: "format", description: "Format", type: "string", defaultValue: "short", defaultForBackend: "first" },
            { name: "color", description: "Color", type: "string", defaultValue: "red", defaultForBackend: "first" },
            { name: "mode", description: "Mode", type: "string", defaultValue: "long", defaultForBackend: "second" },
            { name: "size", description: "Size", type: "string", defaultValue: "small" },
            { name: "pin", description: "Pin", type: "string" }
        ]
    });
    const properties = {
        defaultBackend: "first",
        defaults: { first: "one", second: "two" },
        profiles: {
            one: { type: "first", properties: { exclusive: "first only" } },
            two: { type: "second", properties: { color: "blue", pin: "private-value" }, secure: ["pin"] }
        }
    };
    const get = jest.fn((name: string) => properties.profiles[name as keyof typeof properties.profiles]?.properties);
    const config = {
        properties, mProperties: properties, layers: [], exists: true,
        api: {
            profiles: { get, defaultGet: (type: "first" | "second") => get(properties.defaults[type]), exists: (name: string) => Object.hasOwn(properties.profiles, name) },
            secure: { securePropsForProfile: (name: string) => name === "two" ? ["pin"] : [], findSecure: (): string[] => [] }
        }
    } as unknown as Config;
    const processor = (command: ICommandDefinition = definition) => new CommandProcessor({
        definition: command, fullDefinition: command, envVariablePrefix: "BACKEND_TEST", rootCommandName: "test",
        commandLine: "", promptPhrase: "prompt", helpGenerator: { buildHelp: () => "" }, config
    });
    const params = (args = {}) => ({ silent: true, arguments: { _: [] as string[], $0: "test", valid: true, ...args } });
    let processHandler: jest.SpyInstance;

    beforeEach(() => {
        get.mockClear();
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            config, envVariablePrefix: "BACKEND_TEST",
            loadedConfig: { profiles: [], backends: [{ profileType: "first" }, { profileType: "second" }] }
        } as unknown as ImperativeConfig);
        processHandler = jest.spyOn(TestCmdHandler.prototype, "process").mockResolvedValue(undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        Censor.setCensoredOptions();
    });

    it("isolates defaults, profiles and secure values across invocations of the same processor", async () => {
        const command = processor();
        const original = command.definition;
        const trace = jest.fn();
        Object.defineProperty(command, "log", { get: () => ({ trace, info: jest.fn(), debug: jest.fn(), error: jest.fn() }) });
        expect((await command.invoke(params({ profile: "two" }))).success).toBe(true);
        const selected = processHandler.mock.calls[0][0];
        expect(selected.backend).toEqual({ profileType: "second", profileName: "two" });
        expect(selected.definition.profile.optional).toEqual(["second"]);
        expect(selected.arguments).toMatchObject({
            secondProfile: "two", "second-profile": "two", mode: "long", size: "small", color: "blue", pin: "private-value"
        });
        expect(selected.arguments.format).toBeUndefined();
        expect(selected.arguments.exclusive).toBeUndefined();
        expect(get).not.toHaveBeenCalledWith("one");
        expect(Censor.CENSORED_OPTIONS).toContain("pin");
        expect(JSON.stringify(trace.mock.calls)).not.toContain("private-value");

        expect((await command.invoke(params())).success).toBe(true);
        const next = processHandler.mock.calls[1][0];
        expect(next.backend).toEqual({ profileType: "first", profileName: "one" });
        expect(next.definition.profile.optional).toEqual(["first"]);
        expect(next.arguments).toMatchObject({ format: "short", color: "red", exclusive: "first only" });
        expect(next.arguments.pin).toBeUndefined();
        expect(next.arguments.mode).toBeUndefined();
        expect(command.definition).toEqual(original);
        expect(definition).toEqual(original);
    });

    it("honors CLI values and masks a secure CLI option even in the initial invocation log", async () => {
        const command = processor();
        const log = jest.fn();
        Object.defineProperty(command, "log", { get: () => ({ trace: log, info: log, debug: log, error: log }) });
        expect((await command.invoke(params({ profile: "two", format: "custom", pin: "cli-secret" }))).success).toBe(true);
        expect(processHandler.mock.calls[0][0].arguments).toMatchObject({ format: "custom", pin: "cli-secret" });
        expect(JSON.stringify(log.mock.calls)).toContain("Invoke parameters");
        expect(JSON.stringify(log.mock.calls)).not.toContain("cli-secret");
    });

    it("reads typed environment options for plug-ins without a generated option and prioritizes the CLI", async () => {
        const key = "BACKEND_TEST_OPT_SECOND_PROFILE";
        const previous = process.env[key];
        try {
            process.env[key] = "two";
            const command = processor();
            await command.invoke(params());
            await command.invoke(params({ "first-profile": "one" }));
            expect(processHandler.mock.calls[0][0].backend.profileType).toBe("second");
            expect(processHandler.mock.calls[1][0].backend.profileType).toBe("first");
            expect(processHandler.mock.calls[1][0].arguments.secondProfile).toBeUndefined();
        } finally {
            if (previous == null) delete process.env[key];
            else process.env[key] = previous;
        }
    });

    it("passes the selection to every chained handler", async () => {
        const command = processor({ ...definition, handler: undefined, chainedHandlers: [{ handler }, { handler }] });
        expect((await command.invoke(params({ profile: "two" }))).success).toBe(true);
        expect(processHandler).toHaveBeenCalledTimes(2);
        for (const [call] of processHandler.mock.calls) {
            expect(call.backend).toEqual({ profileType: "second", profileName: "two" });
            expect(call.definition.profile.optional).toEqual(["second"]);
        }
    });

    it("passes real syntax validation in a command tree when a non-default backend is selected", async () => {
        const fullDefinition = CommandPreparer.prepare({
            name: "test", description: "Root", type: "group",
            children: [{ name: "files", description: "Files", type: "group", children: [
                { name: "show", description: "Show", type: "group", children: [{ ...definition, options: [] }] }
            ] }]
        });
        const command = new CommandProcessor({
            definition: fullDefinition.children[0].children[0].children[0], fullDefinition, envVariablePrefix: "BACKEND_TEST",
            rootCommandName: "test", commandLine: "", promptPhrase: "prompt", helpGenerator: { buildHelp: () => "" }, config
        });
        const result = await command.invoke(params({ _: ["files", "show", "list"], profile: "two" }));
        expect(result.error).toBeUndefined();
        expect(result.success).toBe(true);
        expect(processHandler.mock.calls[0][0].backend.profileType).toBe("second");
    });

    it("masks secure options of unselected types and logs the command when selection fails", async () => {
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            config, envVariablePrefix: "BACKEND_TEST",
            loadedConfig: {
                profiles: [{ type: "first", schema: { type: "object", title: "", description: "", properties: {
                    token: { type: "string", secure: true, optionDefinition: { name: "token", description: "", type: "string" } }
                } } }],
                backends: [{ profileType: "first" }, { profileType: "second" }]
            }
        } as unknown as ImperativeConfig);
        for (const profile of ["two", "missing"]) {
            const command = processor();
            const log = jest.fn();
            Object.defineProperty(command, "log", { get: () => ({ trace: log, info: log, debug: log, error: log }) });
            await command.invoke(params({ profile, token: "typed-secret" }));
            expect(JSON.stringify(log.mock.calls)).toContain("Command issued");
            expect(JSON.stringify(log.mock.calls)).not.toContain("typed-secret");
        }
    });

    it("shows only the effective profile with its secure inputs masked", async () => {
        const result = await processor().invoke(params({ profile: "two", showInputsOnly: true }));
        expect(result.data.optionalProfiles).toEqual(["second"]);
        expect(result.data.commandValues.pin).toBe(ConfigConstants.SECURE_VALUE);
        expect(processHandler).not.toHaveBeenCalled();
    });

    it("preserves the selection error code and never invokes the handler on failure", async () => {
        const result = await processor().invoke(params({ profile: "missing" }));
        expect(result.error.errorCode).toBe("BACKEND_PROFILE_INVALID");
        expect(processHandler).not.toHaveBeenCalled();
    });

    it("ignores backend restrictions on ordinary commands", async () => {
        const command = processor({ ...definition, profile: undefined });
        expect((await command.invoke(params())).success).toBe(true);
        expect(processHandler.mock.calls[0][0].backend).toBeUndefined();
        expect(processHandler.mock.calls[0][0].arguments).toMatchObject({ format: "short", mode: "long" });
    });
});
