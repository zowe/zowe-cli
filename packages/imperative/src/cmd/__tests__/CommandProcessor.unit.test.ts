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

import { IInvokeCommandParms } from "../src/doc/parms/IInvokeCommandParms";
import { ICommandDefinition } from "../src/doc/ICommandDefinition";
import { CommandProcessor } from "../src/CommandProcessor";
import { ICommandResponse } from "../src/doc/response/response/ICommandResponse";
import { CommandResponse } from "../src/response/CommandResponse";
import { IHelpGenerator } from "../src/help/doc/IHelpGenerator";
import { ImperativeError } from "../../error";
import { ICommandValidatorResponse } from "../src/doc/response/response/ICommandValidatorResponse";
import { SharedOptions } from "../src/utils/SharedOptions";
import { CliUtils } from "../../utilities/src/CliUtils";
import { WebHelpManager } from "../src/help/WebHelpManager";
import { ImperativeConfig } from "../../utilities/src/ImperativeConfig";
import { setupConfigToLoad } from "../../../__tests__/src/TestUtil";
import { EnvFileUtils, TextUtils } from "../../utilities";
import { join } from "path";
import { EventEmitter } from "events";
import { Config } from "../../config";
import { Censor } from "../../censor";
import * as SessConstants from "../../rest/src/session/SessConstants";
import { Logger } from "../../logger";
import TestCmdHandler, { ERROR_WITH_CONTROL_CHARS } from "./__model__/TestCmdHandler";

jest.mock("../src/syntax/SyntaxValidator");
jest.mock("../src/utils/SharedOptions");
jest.mock("../../utilities/src/ImperativeConfig");

// Persist the original definitions of process.write
const ORIGINAL_STDOUT_WRITE = process.stdout.write;
const ORIGINAL_STDERR_WRITE = process.stderr.write;

// Sample root command name
const SAMPLE_ROOT_COMMAND: string = "fruit";

// Sample command definition without a handler
const SAMPLE_COMMAND_DEFINITION: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: "not_a_real_handler"
};

/**
 * A sample command with some examples attached to it
 */
const SAMPLE_COMMAND_DEFINITION_WITH_EXAMPLES: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: "not_a_real_handler",
    examples: [
        {
            description: "Unripe Banana",
            options: "--banana-color green --is-spoiled false"
        },
        {
            description: "Ripe Banana",
            options: "--banana-color yellow --is-spoiled false"
        },
        {
            description: "Spoiled Banana",
            options: "--banana-color black --is-spoiled true"
        }
    ]
};

// No handler
const SAMPLE_COMMAND_WIH_NO_HANDLER: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command"
};

// Fake/Test handler
const SAMPLE_COMMAND_REAL_HANDLER: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: __dirname + "/__model__/TestCmdHandler"
};

const SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: __dirname + "/__model__/TestArgHandler",
    options: [
        {
            name: "boolean-opt",
            type: "boolean",
            description: "A boolean option.",
        },
        {
            name: "color",
            type: "string",
            description: "The banana color.",
            required: true
        }
    ],
    profile: {
        optional: ["banana"]
    }
};

const SAMPLE_COMMAND_REAL_HANDLER_WITH_POS_OPT: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: __dirname + "/__model__/TestArgHandler",
    positionals: [
        {
            name: "color",
            type: "string",
            description: "The banana color.",
            required: true
        }
    ],
    profile: {
        optional: ["banana"]
    }
};

// More complex command
const SAMPLE_COMPLEX_COMMAND: ICommandDefinition = {
    name: "check",
    description: "The check group",
    type: "group",
    children: [
        {
            name: "the",
            description: "The the group",
            type: "group",
            children: [SAMPLE_COMMAND_DEFINITION]
        },
        {
            name: "for",
            description: "The for group",
            type: "group",
            children: [SAMPLE_COMMAND_DEFINITION]
        }
    ]
};

// More complex command
const SAMPLE_CMD_WITH_OPTS_AND_PROF: ICommandDefinition = {
    name: "sample",
    description: "The sample group",
    type: "group",
    children: [
        {
            name: "cmd",
            description: "The cmd group",
            type: "group",
            children: [SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT]
        }
    ]
};

const SAMPLE_COMMAND_REAL_HANDLER_WITH_DEFAULT_OPT: ICommandDefinition = {
    name: "banana",
    description: "The banana command",
    type: "command",
    handler: __dirname + "/__model__/TestArgHandler",
    options: [
        {
            name: "color",
            type: "string",
            aliases: ["c"],
            description: "The banana color.",
            required: true,
            defaultValue: "green"
        }
    ],
    profile: {
        optional: ["banana"]
    }
};

// A fake instance of the help generator
const FAKE_HELP_GENERATOR: IHelpGenerator = {
    buildHelp: function buildHelp(): string {
        return "Build help invoked!";
    }
};

const ENV_VAR_PREFIX: string = "UNIT_TEST";

/* eslint-disable deprecation/deprecation */
describe("Command Processor", () => {
    describe("Command Processor with --help and --version flags", () => {
        let faultyConfigProcessor: CommandProcessor;

        beforeEach(() => {
            faultyConfigProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummyPrompt",
                config: {
                    validate: () => ({valid: false}), // Simulate faulty config
                } as any,
            });

            jest.spyOn(console, "log").mockImplementation(() => {}); // Prevent console logs in tests
        });

        afterEach(() => {
            jest.restoreAllMocks();
        });

        it("should fail command execution without --help, --help-web or --version if config is faulty", async () => {
            const parms: any = { arguments: { _: ["some", "command"], $0: "" }, silent: true };
            const response: ICommandResponse = await faultyConfigProcessor.invoke(parms);

            expect(response).toBeDefined();
            expect(response.success).toBe(false);
        });
    });
    beforeEach(() => {
        // Mock read stdin
        jest.spyOn(SharedOptions, "readStdinIfRequested").mockResolvedValueOnce(false);
    });

    // Restore everything after each test
    afterEach(() => {
        process.stdout.write = ORIGINAL_STDOUT_WRITE;
        process.stderr.write = ORIGINAL_STDERR_WRITE;
        jest.restoreAllMocks();
    });
    it("should allow us to create an instance", () => {
        let caughtError;

        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (error) {
            caughtError = error;
        }

        expect(caughtError).toBeUndefined();
    });

    it("should detect that no parameters have been supplied", () => {
        let error;
        try {
            new CommandProcessor(undefined);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect no command definition supplied", () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: undefined,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect no help generator supplied", () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: undefined,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect no root command supplied", () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: undefined,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect blank root command supplied", () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: "",
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect missing ENV var prefix", () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: undefined,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should allow us to get the definition", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor.definition).toEqual(SAMPLE_COMMAND_DEFINITION);
    });

    it("should allow us to get the ENV prefix", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor.envVariablePrefix).toEqual(ENV_VAR_PREFIX);
    });

    it("should allow us to get the root command name", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor.rootCommand).toEqual(SAMPLE_ROOT_COMMAND);
    });

    it("should return the definition if no full definition was supplied", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor.fullDefinition).toEqual(SAMPLE_COMMAND_DEFINITION);
    });

    it("should allow us to get the help generator", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor.helpGenerator).toEqual(FAKE_HELP_GENERATOR);
    });

    it("should allow us to get the profile factory", () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        expect(processor instanceof CommandProcessor).toBe(true);
        expect(processor.envVariablePrefix).toEqual(ENV_VAR_PREFIX);
        expect(processor.definition).toEqual(SAMPLE_COMMAND_DEFINITION);
        expect(processor.promptPhrase).toEqual("dummydummy");
    });

    it("should build the help if requested", () => {

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        // Mock the process write
        (process.stdout.write as any) = jest.fn((_data) => {
            return;
        });
        (process.stderr.write as any) = jest.fn((_data) => {
            return;
        });

        const helpResponse: ICommandResponse = processor.help(new CommandResponse());
        expect(helpResponse.stdout.toString()).toMatchSnapshot();
        expect(helpResponse).toMatchSnapshot();
    });

    it("should detect missing parameters to help", () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            processor.help(undefined);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should build the web help if requested", () => {

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        // Mock the process write
        (process.stdout.write as any) = jest.fn((_data) => {
            return;
        });
        (process.stderr.write as any) = jest.fn((_data) => {
            return;
        });
        WebHelpManager.instance.openHelp = jest.fn();

        const helpResponse: ICommandResponse = processor.webHelp(null, new CommandResponse());
        expect(helpResponse.stdout.toString()).toMatchSnapshot();
        expect(helpResponse).toMatchSnapshot();
    });

    it("should log errors thrown by web help", () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        WebHelpManager.instance.openHelp = jest.fn(() => {
            throw new Error("openHelp failed");
        });

        const helpResponse: ICommandResponse = processor.webHelp(null, new CommandResponse());
        expect(helpResponse.success).toEqual(false);
        expect(helpResponse.error).toBeDefined();
        expect(helpResponse.error.msg).toBe("openHelp failed");
    });

    it("should validate the syntax if requested", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const validateResponse: ICommandValidatorResponse = await processor.validate({
            _: [],
            $0: "",
            valid: true
        }, new CommandResponse());
        expect(validateResponse).toMatchSnapshot();
    });

    it("should detect missing command arguments to validate", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            await processor.validate(undefined, new CommandResponse());
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect missing command response to validate", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            await processor.validate({
                _: [],
                $0: "",
                valid: true
            }, undefined);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect missing parameters on invoke", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            await processor.invoke(undefined);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect missing arguments on invoke", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            await processor.invoke({ arguments: undefined });
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect invalid response format on invoke", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            const parms: any = { arguments: { _: [], $0: "" }, responseFormat: "blah", silent: true };
            await processor.invoke(parms);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should detect cli args passed on the arguments object to invoke", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let error;
        try {
            const parms: any = { arguments: { _: undefined, $0: "" }, responseFormat: "json", silent: true };
            await processor.invoke(parms);
        } catch (e) {
            error = e;
        }
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should fail the command if syntax validation fails", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = { arguments: { _: ["banana"], $0: "", valid: false }, responseFormat: "json", silent: true };
        const commandResponse: ICommandResponse = await processor.invoke(parms);

        expect(commandResponse).toBeDefined();
        expect(commandResponse.stderr.toString()).toMatchSnapshot();
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        delete commandResponse.stderr;
        delete commandResponse.stdout;
        expect(commandResponse).toMatchSnapshot();
    });

    it("should formulate the full help command for a more complex command on syntax failure", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: { _: ["check", "for", "banana"], $0: "", valid: false },
            responseFormat: "json", silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);

        expect(commandResponse).toBeDefined();
        expect(commandResponse.stderr.toString()).toMatchSnapshot();
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        delete commandResponse.stderr;
        delete commandResponse.stdout;
        expect(commandResponse).toMatchSnapshot();
    });

    it("should handle an unexpected syntax validation exception", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: { _: ["check", "for", "banana"], $0: "", syntaxThrow: true },
            responseFormat: "json", silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);

        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Unexpected syntax validation error:");
        expect(stderrText).toContain("Syntax validation error!");
        expect(commandResponse.message).toEqual("Unexpected syntax validation error: Syntax validation error!");
        expect(commandResponse.error?.msg).toEqual("Unexpected syntax validation error");
        expect(commandResponse.error?.additionalDetails).toEqual("Syntax validation error!");
    });

    it("should just use the primary command (if it cannot infer the rest of the command) in the syntax help message", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = { arguments: { _: [], $0: "", syntaxThrow: true }, responseFormat: "json", silent: true };
        const commandResponse: ICommandResponse = await processor.invoke(parms);

        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Unexpected syntax validation error:");
        expect(stderrText).toContain("Syntax validation error!");
        expect(commandResponse.message).toEqual("Unexpected syntax validation error: Syntax validation error!");
        expect(commandResponse.error?.msg).toEqual("Unexpected syntax validation error");
        expect(commandResponse.error?.additionalDetails).toEqual("Syntax validation error!");
    });

    it("should mask sensitive CLI options like user and password in log output 1", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "--user fakeUser --password fakePass --token-value fakeToken " +
                "--cert-file-passphrase fakePassphrase --cert-key-file /fake/path",
            promptPhrase: "dummydummy"
        });

        // Mock log.info call
        let logOutput: string = "";
        const mockLogInfo = jest.fn((line) => {
            logOutput += line + "\n";
        });
        Object.defineProperty(processor, "log", {
            get: () => ({
                debug: jest.fn(),
                error: jest.fn(),
                info: mockLogInfo,
                trace: jest.fn()
            })
        });

        const parms: any = { arguments: { _: [], $0: "", syntaxThrow: true }, responseFormat: "json", silent: true };
        await processor.invoke(parms);

        expect(mockLogInfo).toHaveBeenCalled();
        expect(logOutput).toContain("--user fakeUser --password **** --token-value **** --cert-file-passphrase **** --cert-key-file /fake/path");
    });

    it("should mask sensitive CLI options like user and password in log output 2", async () => {
        const realCensoredOptions = Censor.CENSORED_OPTIONS;
        jest.spyOn(Censor, "CENSORED_OPTIONS", "get").mockReturnValue([...realCensoredOptions, "u"]);

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "-u fakeUser --password fakePass --token-value fakeToken " +
                "--cert-file-passphrase fakePassphrase --cert-key-file /fake/path",
            promptPhrase: "dummydummy"
        });

        // Mock log.info call
        let logOutput: string = "";
        const mockLogInfo = jest.fn((line) => {
            logOutput += line + "\n";
        });
        Object.defineProperty(processor, "log", {
            get: () => ({
                debug: jest.fn(),
                error: jest.fn(),
                info: mockLogInfo,
                trace: jest.fn()
            })
        });

        const parms: any = { arguments: { _: [], $0: "", syntaxThrow: true }, responseFormat: "json", silent: true };
        await processor.invoke(parms);

        expect(mockLogInfo).toHaveBeenCalled();
        expect(logOutput).toContain("-u **** --password **** --token-value **** --cert-file-passphrase **** --cert-key-file /fake/path");
    });

    it("should mask sensitive CLI options supplied in the equals-separated form in log output", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "--user fakeUser --password=fakePass --token-value=fakeToken " +
                "--cert-file-passphrase=fakePassphrase --cert-key-file /fake/path",
            promptPhrase: "dummydummy"
        });

        // Mock log.info call
        let logOutput: string = "";
        const mockLogInfo = jest.fn((line) => {
            logOutput += line + "\n";
        });
        Object.defineProperty(processor, "log", {
            get: () => ({
                debug: jest.fn(),
                error: jest.fn(),
                info: mockLogInfo,
                trace: jest.fn()
            })
        });

        const parms: any = { arguments: { _: [], $0: "", syntaxThrow: true }, responseFormat: "json", silent: true };
        await processor.invoke(parms);

        expect(mockLogInfo).toHaveBeenCalled();
        expect(logOutput).toContain("--user fakeUser --password **** --token-value **** --cert-file-passphrase **** --cert-key-file /fake/path");
        expect(logOutput).not.toContain("fakePass");
        expect(logOutput).not.toContain("fakeToken");
        expect(logOutput).not.toContain("fakePassphrase");
    });

    describe("value-based log censorship for the current command", () => {
        let processor: CommandProcessor;

        beforeEach(() => {
            jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
                loadedConfig: { profiles: [] }
            } as unknown as ImperativeConfig);
            processor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: {
                    ...SAMPLE_COMMAND_REAL_HANDLER,
                    options: [{ name: "password", type: "string", description: "Password" }]
                },
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "please"
            });
        });

        afterEach(() => {
            Censor.setCommandArguments();
        });

        it("should mask arbitrary logs before preparation and in handlers, resetting between invocations", async () => {
            const messages: string[] = [];
            const input = "first-cli-secret | second-cli-secret";
            jest.spyOn(processor as any, "prepare").mockImplementation(async (_response: CommandResponse, args: IInvokeCommandParms["arguments"]) => {
                messages.push(Logger.getAppLogger().error(input));
                return args;
            });
            jest.spyOn(TestCmdHandler.prototype, "process").mockImplementation(async () => {
                messages.push(Logger.getAppLogger().error(input));
            });

            for (const password of ["first-cli-secret", "second-cli-secret"]) {
                const result = await processor.invoke({ arguments: { _: [], $0: "zowe", valid: true, password }, silent: true });
                expect(result.success).toBe(true);
            }
            expect(messages).toEqual([
                `${Censor.CENSOR_RESPONSE} | second-cli-secret`, `${Censor.CENSOR_RESPONSE} | second-cli-secret`,
                `first-cli-secret | ${Censor.CENSOR_RESPONSE}`, `first-cli-secret | ${Censor.CENSOR_RESPONSE}`
            ]);
        });

        it("should register arguments resolved from the environment before the handler runs", async () => {
            const envName = `${ENV_VAR_PREFIX}_OPT_PASSWORD`;
            const original = process.env[envName];
            process.env[envName] = "resolved secret phrase";
            let message: string;
            jest.spyOn(TestCmdHandler.prototype, "process").mockImplementation(async (params) => {
                message = Logger.getAppLogger().error("Failed using %s", params.arguments.password);
            });
            try {
                const result = await processor.invoke({ arguments: { _: [], $0: "zowe", valid: true }, silent: true });
                expect(result.success).toBe(true);
                expect(message).toBe(`Failed using ${Censor.CENSOR_RESPONSE}`);
            } finally {
                if (original === undefined) delete process.env[envName];
                else process.env[envName] = original;
            }
        });

        it("should register prompted values before validation and handler execution", async () => {
            const prompt = jest.fn().mockResolvedValue("prompted secret phrase");
            jest.spyOn(CommandResponse.prototype, "console", "get").mockReturnValueOnce({ prompt } as any);
            let message: string;
            jest.spyOn(TestCmdHandler.prototype, "process").mockImplementation(async (params) => {
                message = Logger.getAppLogger().error("Failed using %s", params.arguments.password);
            });
            const result = await processor.invoke({
                arguments: { _: [], $0: "zowe", valid: true, password: "please" }, silent: true
            });
            expect(result.success).toBe(true);
            expect(prompt).toHaveBeenCalledTimes(1);
            expect(message).toBe(`Failed using ${Censor.CENSOR_RESPONSE}`);
        });
    });

    describe("trace-level logging of arguments", () => {
        const vaultPassword = "vaultSecretPwd";
        const vaultTokenValue = "vaultSecretToken";
        const cliPassword = "cliSecretPwd";
        let traceOutput: string;
        let processor: CommandProcessor;

        beforeEach(() => {
            traceOutput = "";
            // Partial ImperativeConfig: only the members touched by invoke() and the censor setup are provided
            jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
                config: {
                    api: { secure: { securePropsForProfile: jest.fn(() => ["password", "tokenValue"]) } },
                    layers: [{ exists: true, path: "zowe.config.json" }],
                    properties: Config.empty(),
                    mProperties: Config.empty()
                },
                envVariablePrefix: "ZOWE"
            } as unknown as ImperativeConfig);

            processor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_COMPLEX_COMMAND,
                definition: {
                    name: "banana",
                    description: "The banana command",
                    type: "command",
                    handler: __dirname + "/__model__/TestCmdHandler",
                    options: [
                        { name: "password", type: "string", description: "The password" },
                        { name: "token-value", type: "string", description: "The token value" }
                    ],
                    profile: { optional: ["fruit"] }
                },
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy",
                config: ImperativeConfig.instance.config
            });

            Object.defineProperty(processor, "log", {
                get: () => ({
                    debug: jest.fn(),
                    error: jest.fn(),
                    info: jest.fn(),
                    trace: jest.fn((line: string) => { traceOutput += line + "\n"; })
                })
            });
        });

        const invokeParms = (): IInvokeCommandParms => ({
            arguments: { _: ["check", "for", "banana"], $0: "", valid: true, password: cliPassword },
            responseFormat: "json",
            silent: true
        });

        it("should not write config-vault or CLI credentials to the trace log", async () => {
            // Simulates the secure (vault) values that prepare() merges into the arguments from the config
            jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({
                "password": vaultPassword,
                "token-value": vaultTokenValue
            });

            const commandResponse: ICommandResponse = await processor.invoke(invokeParms());

            expect(commandResponse.success).toBe(true);
            expect(traceOutput).toContain("Invoke parameters:");
            expect(traceOutput).toContain("Arguments extracted from the config:");
            expect(traceOutput).toContain("Full argument object constructed:");
            expect(traceOutput).toContain(`password: '${Censor.CENSOR_RESPONSE}'`);
            expect(traceOutput).toContain(`'token-value': '${Censor.CENSOR_RESPONSE}'`);
            expect(traceOutput).not.toContain(vaultPassword);
            expect(traceOutput).not.toContain(vaultTokenValue);
            expect(traceOutput).not.toContain(cliPassword);
        });

        it("should log only the censor mask, and still run the command, if censoring a trace dump fails", async () => {
            jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({ password: vaultPassword });
            jest.spyOn(Censor, "censorObject").mockImplementation(() => { throw new Error("censor failure"); });

            const commandResponse: ICommandResponse = await processor.invoke(invokeParms());

            expect(commandResponse.success).toBe(true);
            expect(traceOutput).toContain(`Invoke parameters:\n${Censor.CENSOR_RESPONSE}`);
            expect(traceOutput).toContain(`Full argument object constructed:\n${Censor.CENSOR_RESPONSE}`);
            expect(traceOutput).not.toContain(vaultPassword);
            expect(traceOutput).not.toContain(cliPassword);
        });
    });

    it("should mask a sensitive value containing embedded whitespace using the parsed arguments", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "--password two words",
            promptPhrase: "dummydummy"
        });

        // Mock log.info call
        let logOutput: string = "";
        const mockLogInfo = jest.fn((line) => {
            logOutput += line + "\n";
        });
        Object.defineProperty(processor, "log", {
            get: () => ({
                debug: jest.fn(),
                error: jest.fn(),
                info: mockLogInfo,
                trace: jest.fn()
            })
        });

        const parms: any = {
            arguments: { _: [], $0: "", password: "two words", syntaxThrow: true },
            responseFormat: "json",
            silent: true
        };
        await processor.invoke(parms);

        expect(mockLogInfo).toHaveBeenCalled();
        expect(logOutput).toContain(`--password ${Censor.CENSOR_RESPONSE}`);
        expect(logOutput).not.toContain("two words");
        expect(logOutput).not.toMatch(/\bwords\b/);
    });

    it("should handle not being able to instantiate the handler", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Handler Instantiation Failed:");
        expect(stderrText).toContain("Could not instantiate the handler not_a_real_handler for command banana");
        expect(stderrText).toContain("Error Details:");
        expect(stderrText).toContain("Cannot find module 'not_a_real_handler' from 'packages/imperative/src/cmd/src/CommandProcessor.ts'");
        expect(commandResponse.message).toEqual("Could not instantiate the handler not_a_real_handler for command banana");
        expect(commandResponse.error?.msg).toEqual("Could not instantiate the handler not_a_real_handler for command banana");
        expect(commandResponse.error?.additionalDetails).toEqual(
            "Cannot find module 'not_a_real_handler' from 'packages/imperative/src/cmd/src/CommandProcessor.ts'"
        );
    });

    it("should handle not being able to instantiate a chained handler", async () => {
        // Allocate the command processor
        const commandDef: ICommandDefinition = JSON.parse(JSON.stringify(SAMPLE_COMMAND_DEFINITION));
        delete commandDef.handler;
        commandDef.chainedHandlers = [{
            handler: "not_a_real_chained_handler"
        }];
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: commandDef,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        expect(commandResponse.stderr.toString()).toContain(commandDef.chainedHandlers[0].handler);
    });

    it("should preserve the config warning through two successful chained handlers", async () => {
        const warning = "Skipped untrusted project config";
        const commandDef: ICommandDefinition = JSON.parse(JSON.stringify(SAMPLE_COMMAND_REAL_HANDLER));
        const handler = commandDef.handler;
        delete commandDef.handler;
        commandDef.chainedHandlers = [
            {
                handler,
            },
            {
                handler,
            }
        ];
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: commandDef,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        (processor as any).mConfig = { untrustedConfigFilesMessage: warning };

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwImperative: false
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.success).toBe(true);
        expect(commandResponse.stderr.toString()).toBe(`Warning: ${warning}\n`);
    });

    it("should handle an imperative error thrown from a chained handler", async () => {
        const commandDef: ICommandDefinition = JSON.parse(JSON.stringify(SAMPLE_COMMAND_REAL_HANDLER));
        const handlerWithError = commandDef.handler;
        delete commandDef.handler;
        commandDef.chainedHandlers = [{
            handler: handlerWithError,
            mapping: [
                {
                    from: "throwImperative",
                    mapFromArguments: true,
                    to: "throwImperative",
                    applyToHandlers: [0]
                },
                {
                    from: "valid",
                    mapFromArguments: true,
                    to: "valid",
                    applyToHandlers: [0]
                }
            ]
        }];
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: commandDef,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwImperative: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        const stringifiedError: string = JSON.stringify(commandResponse.error).toLowerCase();
        expect(stringifiedError).toContain("error");
        expect(stringifiedError).toContain("handler");
    });

    it("should not strip tabs from the imperative error message", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwErrorWithTab: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("\tTab!\tTab again!");
        expect(stderrText).toContain("Line should not be indented");
        expect(stderrText).toContain("More details!");
        expect(commandResponse.success).toEqual(false);
        expect(commandResponse.exitCode).toEqual(1);
        expect(commandResponse.data).toEqual({});
        expect(commandResponse.message).toEqual("\tTab!\tTab again!\nLine should not be indented");
        expect(commandResponse.error?.msg).toEqual("\tTab!\tTab again!\nLine should not be indented");
        expect(commandResponse.error?.additionalDetails).toEqual("More details!");
    });

    it("should redact sensitive environment variables from the handler-error diagnostic log", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        // Capture everything written at ERROR level (the diagnostic block uses printf-style args)
        let errorOutput = "";
        const mockLogError = jest.fn((...args) => { errorOutput += args.join(" ") + "\n"; });
        Object.defineProperty(processor, "log", {
            get: () => ({ debug: jest.fn(), error: mockLogError, info: jest.fn(), trace: jest.fn() })
        });

        process.env.ZOWE_OPT_PASSWORD = "superSecretPwd";
        process.env.MY_DIAG_TEST_HOST = "visibleHostValue";
        // Inject an equals-form credential into argv to prove the diagnostic argv line is censored too
        const originalArgv = process.argv;
        process.argv = [...process.argv, "--password=argvSecretPwd"];
        try {
            const parms: any = {
                arguments: { _: ["check", "for", "banana"], $0: "", valid: true, throwImperative: true },
                responseFormat: "json",
                silent: true
            };
            await processor.invoke(parms);

            expect(errorOutput).toContain("Environmental variables:");
            // Sensitive env value must be redacted; non-sensitive value preserved
            expect(errorOutput).not.toContain("superSecretPwd");
            expect(errorOutput).toContain(Censor.CENSOR_RESPONSE);
            expect(errorOutput).toContain("visibleHostValue");
            // Equals-form credential in argv must be redacted
            expect(errorOutput).not.toContain("argvSecretPwd");
            expect(errorOutput).toContain(`--password=${Censor.CENSOR_RESPONSE}`);
        } finally {
            process.argv = originalArgv;
            delete process.env.ZOWE_OPT_PASSWORD;
            delete process.env.MY_DIAG_TEST_HOST;
        }
    });

    it("should redact sensitive environment variables from the handler-load-failure diagnostic log", async () => {
        // SAMPLE_COMMAND_DEFINITION points at a non-existent handler, exercising attemptHandlerLoad's error path
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_DEFINITION,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        let errorOutput = "";
        const mockLogError = jest.fn((...args) => { errorOutput += args.join(" ") + "\n"; });
        Object.defineProperty(processor, "log", {
            get: () => ({ debug: jest.fn(), error: mockLogError, info: jest.fn(), trace: jest.fn() })
        });

        process.env.AWS_SECRET_ACCESS_KEY = "awsSuperSecret";
        process.env.MY_DIAG_TEST_PORT = "visiblePortValue";
        // Inject an equals-form credential into argv to prove the diagnostic argv line is censored too
        const originalArgv = process.argv;
        process.argv = [...process.argv, "--token-value=argvSecretToken"];
        try {
            const parms: any = {
                arguments: { _: ["check", "for", "banana"], $0: "", valid: true },
                responseFormat: "json",
                silent: true
            };
            await processor.invoke(parms);

            expect(errorOutput).toContain("Environmental variables:");
            expect(errorOutput).not.toContain("awsSuperSecret");
            expect(errorOutput).toContain(Censor.CENSOR_RESPONSE);
            expect(errorOutput).toContain("visiblePortValue");
            // Equals-form credential in argv must be redacted
            expect(errorOutput).not.toContain("argvSecretToken");
            expect(errorOutput).toContain(`--token-value=${Censor.CENSOR_RESPONSE}`);
        } finally {
            process.argv = originalArgv;
            delete process.env.AWS_SECRET_ACCESS_KEY;
            delete process.env.MY_DIAG_TEST_PORT;
        }
    });

    describe.each<[string, ICommandDefinition]>([
        ["handler error", SAMPLE_COMMAND_REAL_HANDLER],
        ["handler load failure", SAMPLE_COMMAND_DEFINITION]
    ])("diagnostic argument redaction on %s", (_name, definition) => {
        const secret = "correct horse battery";

        it.each<[string, string[]]>([
            ["separate value", ["--cert-file-passphrase", secret]],
            ["equals value", [`--cert-file-passphrase=${secret}`]],
            ["camel case", ["--certFilePassphrase", secret]],
            ["repeated option", ["--cert-file-passphrase", secret, "--cert-file-passphrase", "second secret phrase"]],
            ["mixed forms", [`--cert-file-passphrase=${secret}`, "--cert-file-passphrase", "second secret phrase"]]
        ])("should redact the entire secret for %s", async (_form, secretArgs: string[]) => {
            const processor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_COMPLEX_COMMAND,
                definition,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
            let diagnosticArgv = "";
            Object.defineProperty(processor, "log", {
                get: () => ({
                    debug: jest.fn(), info: jest.fn(), trace: jest.fn(),
                    error: (...args: unknown[]) => {
                        if ((args[0] as string).startsWith("Diagnostic information:")) {
                            diagnosticArgv = args[3] as string;
                        }
                    }
                })
            });
            const originalArgv = process.argv;
            const argv = ["node", "zowe", ...secretArgs, "--host", "visibleHost"];
            process.argv = [...argv];
            try {
                const response = await processor.invoke({
                    arguments: { _: ["check", "for", "banana"], $0: "", valid: true, throwImperative: true },
                    responseFormat: "json",
                    silent: true
                });
                expect(response.success).toBe(false);
                expect(diagnosticArgv).toContain(Censor.CENSOR_RESPONSE);
                expect(diagnosticArgv).toContain("--host visibleHost");
                expect(diagnosticArgv).not.toMatch(/\b(correct|horse|battery|second|secret|phrase)\b/);
                expect(process.argv).toEqual(argv);
            } finally {
                process.argv = originalArgv;
            }
        });
    });

    it("should handle an imperative error with JSON causeErrors", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwImperative: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Unable to perform this operation due to the following problem");
        expect(stderrText).toContain("Handler threw an imperative error!");
        expect(stderrText).toContain("Response From Service");
        expect(stderrText).toContain("jsonCause: causeErrors are a JSON object");
        expect(stderrText).toContain("Diagnostic Information");
        expect(stderrText).toContain("More details!");
        expect(commandResponse.message).toEqual("Handler threw an imperative error!");
        expect(commandResponse.error?.msg).toEqual("Handler threw an imperative error!");
        expect(commandResponse.error?.additionalDetails).toEqual("More details!");
    });

    it("should handle an imperative error with string causeErrors", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwImpStringCause: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Unable to perform this operation due to the following problem");
        expect(stderrText).toContain("Handler threw an imperative error!");
        expect(stderrText).toContain("Response From Service");
        expect(stderrText).toContain("causeErrors are just contained in a string");
        expect(stderrText).toContain("Diagnostic Information");
        expect(stderrText).toContain("More details!");
        expect(commandResponse.message).toEqual("Handler threw an imperative error!");
        expect(commandResponse.error?.msg).toEqual("Handler threw an imperative error!");
        expect(commandResponse.error?.additionalDetails).toEqual("More details!");
    });

    describe("handler error output as plain text", () => {
        // eslint-disable-next-line no-control-regex
        const CONTROL_CHARACTERS = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/;
        let originalForceColor: string | undefined;
        let originalChalkLevel: number;

        beforeEach(() => {
            originalForceColor = process.env.FORCE_COLOR;
            originalChalkLevel = TextUtils.chalk.level;
            process.env.FORCE_COLOR = "0";
        });

        afterEach(() => {
            if (originalForceColor == null) {
                delete process.env.FORCE_COLOR;
            } else {
                process.env.FORCE_COLOR = originalForceColor;
            }
            TextUtils.chalk.level = originalChalkLevel;
        });

        // Run the handler with stderr as a terminal, and capture the text written to it
        const invokeRealHandler = async (handlerArgs: Record<string, boolean>):
            Promise<ICommandResponse & { stderrText: string }> => {
            const setTty = (value: boolean | undefined) => Object.defineProperty(process.stderr, "isTTY", { value, configurable: true });
            const written: string[] = [];
            jest.spyOn(process.stdout, "write").mockImplementation(() => true);
            jest.spyOn(process.stderr, "write").mockImplementation((data: any) => {
                // Ignore the logger's own timestamped output, which is not part of the command response
                if (!/^\[\d{4}\/\d{2}\/\d{2} /.test(data.toString())) {
                    written.push(data.toString());
                }
                return true;
            });
            setTty(true);
            const processor: CommandProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_COMPLEX_COMMAND,
                definition: SAMPLE_COMMAND_REAL_HANDLER,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
            try {
                const commandResponse = await processor.invoke({
                    arguments: { _: ["check", "for", "banana"], $0: "", valid: true, ...handlerArgs },
                    responseFormat: "default",
                    silent: false
                });
                return { ...commandResponse, stderrText: written.join("") };
            } finally {
                setTty(undefined);
                jest.restoreAllMocks();
            }
        };

        it("should print imperative error details as plain text", async () => {
            const commandResponse = await invokeRealHandler({ throwImpWithControlChars: true });
            const { stderrText } = commandResponse;
            expect(stderrText).not.toMatch(CONTROL_CHARACTERS);
            expect(stderrText).not.toContain("[31m");
            expect(stderrText).toContain("Handler threw an imperative error!");
            expect(stderrText).toContain("Response From Service");
            expect(stderrText).toContain("jsonCause: causeErrors are a JSON object");
            expect(stderrText).toContain("Diagnostic Information");
            expect(stderrText).toContain("More details!");
        });

        it("should keep the unmodified imperative error details in the JSON response", async () => {
            const commandResponse = await invokeRealHandler({ throwImpWithControlChars: true });
            expect(commandResponse.success).toBe(false);
            expect(commandResponse.message).toEqual(ERROR_WITH_CONTROL_CHARS.msg);
            expect(commandResponse.error?.msg).toEqual(ERROR_WITH_CONTROL_CHARS.msg);
            expect(commandResponse.error?.causeErrors).toEqual(ERROR_WITH_CONTROL_CHARS.causeErrors);
            expect(commandResponse.error?.additionalDetails).toEqual(ERROR_WITH_CONTROL_CHARS.additionalDetails);
        });

        it("should print a text response from the service as plain text with tabs, line breaks, and page breaks", async () => {
            const commandResponse = await invokeRealHandler({ throwImpStringCauseWithControlChars: true });
            const { stderrText } = commandResponse;
            expect(stderrText).not.toMatch(CONTROL_CHARACTERS);
            expect(stderrText).toContain("Response From Service");
            expect(stderrText).toContain("causeErrors are just\f contained\r\n in a\tstring");
        });

        it.each([
            ["an error thrown by the handler", { throwErrorWithControlChars: true }, "Fail with Error"],
            ["a rejection with a message", { rejectWithControlChars: true }, "Rejected with a message"]
        ])("should print %s as plain text", async (_desc, handlerArgs, expectedText) => {
            const commandResponse = await invokeRealHandler(handlerArgs);
            const { stderrText } = commandResponse;
            expect(commandResponse.success).toBe(false);
            expect(stderrText).not.toMatch(CONTROL_CHARACTERS);
            expect(stderrText).toContain(expectedText);
        });
    });

    it("should handle an error thrown from the handler", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                throwError: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);

        expect(commandResponse).toBeDefined();
        expect(commandResponse.success).toBe(false);
        expect(commandResponse.message).toMatch(
            /Unexpected Command Error: Cannot read (property 'doesnt' of undefined|properties of undefined \(reading 'doesnt'\))/
        );
        expect(commandResponse?.error?.msg).toMatch(/Cannot read (property 'doesnt' of undefined|properties of undefined \(reading 'doesnt'\))/);
        expect(commandResponse?.stdout?.toString().length).toBe(0);
        expect(commandResponse?.stderr?.toString()).toContain("Unexpected Command Error:");
        expect(commandResponse?.stderr?.toString()).toContain("Message:");
        expect(commandResponse?.stderr?.toString()).toContain("Stack:");
        expect(commandResponse?.error?.stack).toMatch(
            /TypeError: Cannot read (property 'doesnt' of undefined|properties of undefined \(reading 'doesnt'\))/
        );
    });

    it("should buffer the warning with stderr and preserve the handler's JSON error details", async () => {
        const message = "Ignored project config: /shared/zowe.config.json (untrusted directory)";
        const writeStdout = jest.spyOn(process.stdout, "write").mockImplementation(() => true);
        const writeStderr = jest.spyOn(process.stderr, "write").mockImplementation(() => true);
        const processor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        (processor as any).mConfig = { untrustedConfigFilesMessage: message };
        const result = await processor.invoke({
            arguments: { _: [], $0: "", valid: true, throwImperative: true },
            responseFormat: "json"
        });
        expect(result.success).toBe(false);
        expect(writeStderr).not.toHaveBeenCalledWith(expect.stringContaining(message));
        expect(result.stderr.toString()).toContain(`Warning: ${message}\n`);
        expect(JSON.parse(writeStdout.mock.calls[0][0].toString()).stderr).toBe(result.stderr.toString());
        expect(result.error.additionalDetails).toBe("More details!");
    });

    it("should handle the handler rejecting with a message", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                rejectWithMessage: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        const stderrText = (commandResponse.stderr as Buffer).toString();
        expect(stderrText).toContain("Command Error:");
        expect(stderrText).toContain("Rejected with a message");
        expect(commandResponse.success).toEqual(false);
        expect(commandResponse.exitCode).toEqual(1);
        expect(commandResponse.message).toEqual("Rejected with a message");
        expect(commandResponse.error?.msg).toEqual("Rejected with a message");
        expect(commandResponse.error?.additionalDetails).not.toBeDefined();
    });

    it("should handle the handler rejecting with no messages", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
                rejectWithNothing: true
            },
            responseFormat: "json",
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should invoke the handler and return success=true if the handler was successful", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should display input value for simple parm when --show-inputs-only flag is set", async () => {

        // values to test
        const parm1Key = `parm1`;
        const parm1Value = `value1`;

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
            definition: { // `object`
                name: "banana",
                description: "The banana command",
                type: "command",
                handler: __dirname + "/__model__/TestCmdHandler",
                options: [
                    {
                        name: parm1Key,
                        type: "string",
                        description: "The first parameter",
                    }
                ],
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.commandValues[parm1Key]).toBe(parm1Value);
    });

    it("should include skipped config warnings keyed by file path in --show-inputs-only", async () => {
        const skipped = { "/shared/zowe.config.json": "Untrusted directory." };
        const processor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        (processor as any).mConfig = { layers: [], untrustedConfigFiles: skipped };
        const result = await processor.invoke({
            arguments: { _: [], $0: "", valid: true, showInputsOnly: true },
            silent: true
        });
        expect(result.success).toBe(true);
        expect(result.data.untrustedConfigFiles).toEqual(skipped);
    });

    it("should display input value for simple parm when --show-inputs-only flag is set with a chained handler", async () => {

        // values to test
        const parm1Key = `parm1`;
        const parm1Value = `value1`;

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
            definition: { // `object`
                name: "banana",
                description: "The banana command",
                type: "command",
                chainedHandlers: [
                    {
                        handler: __dirname + "/__model__/TestCmdHandler",
                        mapping: [
                            {
                                from: parm1Key,
                                to: parm1Key,
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            }
                        ]
                    }
                ],
                options: [
                    {
                        name: parm1Key,
                        type: "string",
                        description: "The first parameter",
                    }
                ],
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.commandValues[parm1Key]).toBe(parm1Value);
    });

    it("should display input value for simple parm when --show-inputs-only flag is set and team config exists", async () => {

        // values to test
        const parm1Key = `parm1`;
        const parm1Value = `value1`;

        await setupConfigToLoad({
            "profiles": {
                "fruit": {
                    "properties": {
                        "origin": "California"
                    },
                    "profiles": {
                        "apple": {
                            "type": "fruit",
                            "properties": {
                                "color": "red"
                            }
                        },
                        "banana": {
                            "type": "fruit",
                            "properties": {
                                "color": "yellow"
                            }
                        },
                        "orange": {
                            "type": "fruit",
                            "properties": {
                                "color": "orange"
                            }
                        }
                    },
                    "secure": []
                }
            },
            "defaults": {
                "fruit": "fruit.apple",
                "banana": "fruit.banana"
            },
            "plugins": [
                "@zowe/fruit-for-imperative"
            ]
        });

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF, // `group action`
            definition: {
                name: "banana",
                description: "The banana command",
                type: "command",
                handler: __dirname + "/__model__/TestArgHandler",
                options: [
                    {
                        name: "boolean-opt",
                        type: "boolean",
                        description: "A boolean option.",
                    },
                    {
                        name: "color",
                        type: "string",
                        description: "The banana color.",
                        required: true
                    }
                ],
                profile: {
                    optional: ["banana"]
                }
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.locations.length).toBeGreaterThan(0);
        expect(commandResponse.data.optionalProfiles[0]).toBe(`banana`);
        expect(commandResponse.data.requiredProfiles).toBeUndefined();
        expect(commandResponse.data.authenticationType).toBe(SessConstants.AUTH_TYPE_NONE);
    });

    it("should display input value for simple parm when --show-inputs-only flag is set and team config exists with a chained handler", async () => {

        // values to test
        const parm1Key = `parm1`;
        const parm1Value = `value1`;

        await setupConfigToLoad({
            "profiles": {
                "fruit": {
                    "properties": {
                        "origin": "California"
                    },
                    "profiles": {
                        "apple": {
                            "type": "fruit",
                            "properties": {
                                "color": "red"
                            }
                        },
                        "banana": {
                            "type": "fruit",
                            "properties": {
                                "color": "yellow"
                            }
                        },
                        "orange": {
                            "type": "fruit",
                            "properties": {
                                "color": "orange"
                            }
                        }
                    },
                    "secure": []
                }
            },
            "defaults": {
                "fruit": "fruit.apple",
                "banana": "fruit.banana"
            },
            "plugins": [
                "@zowe/fruit-for-imperative"
            ]
        });

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF, // `group action`
            definition: {
                name: "banana",
                description: "The banana command",
                type: "command",
                chainedHandlers: [
                    {
                        handler: __dirname + "/__model__/TestArgHandler",
                        mapping: [
                            {
                                from: parm1Key,
                                to: parm1Key,
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            },
                            {
                                from: "boolean-opt",
                                to: "boolean-opt",
                                mapFromArguments: true,
                                applyToHandlers: [0],
                                optional: true
                            },
                            {
                                from: "color",
                                to: "color",
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            }
                        ]
                    }
                ],
                options: [
                    {
                        name: "boolean-opt",
                        type: "boolean",
                        description: "A boolean option.",
                    },
                    {
                        name: "color",
                        type: "string",
                        description: "The banana color.",
                        required: true
                    }
                ],
                profile: {
                    optional: ["banana"]
                }
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.locations.length).toBeGreaterThan(0);
        expect(commandResponse.data.optionalProfiles[0]).toBe(`banana`);
        expect(commandResponse.data.requiredProfiles).toBeUndefined();
        expect(commandResponse.data.authenticationType).toBe(SessConstants.AUTH_TYPE_NONE);
    });

    it("should mask input value for a default secure parm when --show-inputs-only flag is set", async () => {

        // values to test
        const secretParmKey = `brownSpots`;
        const secretParmValue = true;
        const secure = `(secure value)`;

        await setupConfigToLoad({
            "profiles": {
                "fruit": {
                    "properties": {
                        "origin": "California"
                    },
                    "profiles": {
                        "apple": {
                            "type": "fruit",
                            "properties": {
                                "color": "red"
                            }
                        },
                        "banana": {
                            "type": "fruit",
                            "properties": {
                                "color": "yellow",
                                secretParmKey : secretParmValue
                            },
                            "secure": [
                                secretParmKey
                            ]
                        },
                        "orange": {
                            "type": "fruit",
                            "properties": {
                                "color": "orange"
                            }
                        }
                    }
                }
            },
            "defaults": {
                "fruit": "fruit.apple",
                "banana": "fruit.banana"
            },
            "plugins": [
                "@zowe/fruit-for-imperative"
            ]
        });

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF, // `group action`
            definition: {
                name: "banana",
                description: "The banana command",
                type: "command",
                handler: __dirname + "/__model__/TestArgHandler",
                options: [
                    {
                        name: "boolean-opt",
                        type: "boolean",
                        description: "A boolean option.",
                    },
                    {
                        name: "color",
                        type: "string",
                        description: "The banana color.",
                        required: true
                    },
                    {
                        name: secretParmKey,
                        type: "boolean",
                        description: "Whether or not the banana has brown spots"
                    },
                ],
                profile: {
                    optional: ["banana"]
                }
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [secretParmKey]: secretParmValue,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.locations.length).toBeGreaterThan(0);
        expect(commandResponse.data.optionalProfiles[0]).toBe(`banana`);
        expect(commandResponse.data.commandValues[secretParmKey]).toBe(secure);
        expect(commandResponse.data.requiredProfiles).toBeUndefined();
        expect(commandResponse.data.authenticationType).toBe(SessConstants.AUTH_TYPE_NONE);
    });

    it("should mask input value for a default secure parm when --show-inputs-only flag is set with chained handlers", async () => {

        // values to test
        const secretParmKey = `brownSpots`;
        const secretParmValue = true;
        const secure = `(secure value)`;

        await setupConfigToLoad({
            "profiles": {
                "fruit": {
                    "properties": {
                        "origin": "California"
                    },
                    "profiles": {
                        "apple": {
                            "type": "fruit",
                            "properties": {
                                "color": "red"
                            }
                        },
                        "banana": {
                            "type": "fruit",
                            "properties": {
                                "color": "yellow",
                                secretParmKey : secretParmValue
                            },
                            "secure": [
                                secretParmKey
                            ]
                        },
                        "orange": {
                            "type": "fruit",
                            "properties": {
                                "color": "orange"
                            }
                        }
                    }
                }
            },
            "defaults": {
                "fruit": "fruit.apple",
                "banana": "fruit.banana"
            },
            "plugins": [
                "@zowe/fruit-for-imperative"
            ]
        });

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF, // `group action`
            definition: {
                name: "banana",
                description: "The banana command",
                type: "command",
                chainedHandlers: [
                    {
                        handler: __dirname + "/__model__/TestArgHandler",
                        mapping: [
                            {
                                from: "boolean-opt",
                                to: "boolean-opt",
                                mapFromArguments: true,
                                applyToHandlers: [0],
                                optional: true
                            },
                            {
                                from: "color",
                                to: "color",
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            },
                            {
                                from: secretParmKey,
                                to: secretParmKey,
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            }
                        ]
                    }
                ],
                options: [
                    {
                        name: "boolean-opt",
                        type: "boolean",
                        description: "A boolean option.",
                    },
                    {
                        name: "color",
                        type: "string",
                        description: "The banana color.",
                        required: true
                    },
                    {
                        name: secretParmKey,
                        type: "boolean",
                        description: "Whether or not the banana has brown spots"
                    },
                ],
                profile: {
                    optional: ["banana"]
                }
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [secretParmKey]: secretParmValue,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.locations.length).toBeGreaterThan(0);
        expect(commandResponse.data.optionalProfiles[0]).toBe(`banana`);
        expect(commandResponse.data.commandValues[secretParmKey]).toBe(secure);
        expect(commandResponse.data.requiredProfiles).toBeUndefined();
        expect(commandResponse.data.authenticationType).toBe(SessConstants.AUTH_TYPE_NONE);
    });

    it.each(Censor.SECURE_PROMPT_OPTIONS)("should mask input value for secure parm %s when --show-inputs-only flag is set", async (propName) => {

        // values to test
        const parm1Key = CliUtils.getOptionFormat(propName).kebabCase;
        const parm1Value = `secret`;
        const secure = `(secure value)`;
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            config: {
                api: {
                    secure: {
                        securePropsForProfile: jest.fn(() => [propName])
                    }
                },
                layers: [{ exists: true, path: "zowe.config.json" }],
                properties: Config.empty(),
                mProperties: Config.empty()
            },
            envVariablePrefix: "ZOWE"
        } as any);

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
            definition: { // `object`
                name: "banana",
                description: "The banana command",
                type: "command",
                handler: __dirname + "/__model__/TestCmdHandler",
                options: [
                    {
                        name: parm1Key,
                        type: "string",
                        description: "The first parameter",
                    }
                ],
                profile: {
                    optional: ["fruit"]
                }
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        // return the "fake" args object with values from profile
        jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({});

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.commandValues[parm1Key]).toBe(secure);
        expect(commandResponse.stderr.toString()).toContain(`Some inputs are not displayed`);
    });

    it.each(Censor.SECURE_PROMPT_OPTIONS)("should mask input value for secure parm %s when --show-inputs-only flag is set with chained handlers",
        async (propName) => {

            // values to test
            const parm1Key = CliUtils.getOptionFormat(propName).kebabCase;
            const parm1Value = `secret`;
            const secure = `(secure value)`;
            jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
                config: {
                    api: {
                        secure: {
                            securePropsForProfile: jest.fn(() => [propName])
                        }
                    },
                    layers: [{ exists: true, path: "zowe.config.json" }],
                    properties: Config.empty(),
                    mProperties: Config.empty()
                },
                envVariablePrefix: "ZOWE"
            } as any);

            // Allocate the command processor
            const processor: CommandProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
                definition: { // `object`
                    name: "banana",
                    description: "The banana command",
                    type: "command",
                    chainedHandlers: [
                        {
                            handler: __dirname + "/__model__/TestCmdHandler",
                            mapping: [
                                {
                                    from: parm1Key,
                                    to: parm1Key,
                                    mapFromArguments: true,
                                    applyToHandlers: [0]
                                }
                            ]
                        }
                    ],
                    options: [
                        {
                            name: parm1Key,
                            type: "string",
                            description: "The first parameter",
                        }
                    ],
                    profile: {
                        optional: ["fruit"]
                    }
                },
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy",
                config: ImperativeConfig.instance.config
            });

            // return the "fake" args object with values from profile
            jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({});

            const parms: any = {
                arguments: {
                    _: ["check", "for", "banana"],
                    $0: "",
                    [parm1Key]: parm1Value,
                    valid: true,
                    showInputsOnly: true,
                },
                silent: true
            };
            const commandResponse: ICommandResponse = await processor.invoke(parms);
            expect(commandResponse.data.commandValues[parm1Key]).toBe(secure);
            expect(commandResponse.stderr.toString()).toContain(`Some inputs are not displayed`);
        });

    it("should not mask input value for a secure parm when --show-inputs-only flag is set with env setting", async () => {

        // values to test
        const parm1Key = `user`;
        const parm1Value = `secret`;

        process.env["test-cli_SHOW_SECURE_ARGS"] = "true";

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
            definition: { // `object`
                name: "banana",
                description: "The banana command",
                type: "command",
                handler: __dirname + "/__model__/TestCmdHandler",
                options: [
                    {
                        name: parm1Key,
                        type: "string",
                        description: "The first parameter",
                    }
                ],
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.commandValues[parm1Key]).toBe(parm1Value);
        expect(commandResponse.stderr.toString()).not.toContain(`Some inputs are not displayed`);

        delete process.env["test-cli_SHOW_SECURE_ARGS"];
    });

    it("should not mask input value for a secure parm when --show-inputs-only flag is set with env setting and chained handlers", async () => {

        // values to test
        const parm1Key = `user`;
        const parm1Value = `secret`;

        process.env["test-cli_SHOW_SECURE_ARGS"] = "true";

        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND, // `group action`
            definition: { // `object`
                name: "banana",
                description: "The banana command",
                type: "command",
                chainedHandlers: [
                    {
                        handler: __dirname + "/__model__/TestCmdHandler",
                        mapping: [
                            {
                                from: parm1Key,
                                to: parm1Key,
                                mapFromArguments: true,
                                applyToHandlers: [0]
                            }
                        ]
                    }
                ],
                options: [
                    {
                        name: parm1Key,
                        type: "string",
                        description: "The first parameter",
                    }
                ],
            },
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                [parm1Key]: parm1Value,
                valid: true,
                showInputsOnly: true,
            },
            silent: true
        };
        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.data.commandValues[parm1Key]).toBe(parm1Value);
        expect(commandResponse.stderr.toString()).not.toContain(`Some inputs are not displayed`);

        delete process.env["test-cli_SHOW_SECURE_ARGS"];
    });

    it("should invoke the handler and process daemon response and then return success=true if the handler was successful", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            daemonContext: {
                response: {
                    cwd: process.cwd(),
                    env: { UNIT_TEST_ENV: "new" }
                }
            }
        });

        jest.spyOn(process, "chdir");
        const mockConfigReload = jest.fn();
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            config: { reload: mockConfigReload }
        } as any);

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };
        process.env.UNIT_TEST_ENV = "old";
        try {
            const envVarCount = Object.keys(process.env).length;
            const commandResponse: ICommandResponse = await processor.invoke(parms);
            expect(commandResponse).toBeDefined();
            expect(commandResponse).toMatchSnapshot();
            expect(process.chdir).toHaveBeenCalledTimes(1);
            if (process.platform === "win32") {
                // Test that env vars are case insensitive (Path vs PATH)
                expect(process.env.Unit_Test_Env).toBe("new");
            } else {
                expect(process.env.UNIT_TEST_ENV).toBe("new");
            }
            expect(Object.keys(process.env).length).toBe(envVarCount);  // Ensure that env vars were preserved
            expect(mockConfigReload).toHaveBeenCalledTimes(1);
        } finally {
            delete process.env.UNIT_TEST_ENV;
        }
    });

    describe("project config trust at command time", () => {
        const configPath = "/project/zowe.config.json";
        const warning = `Skipped ${configPath}`;
        const question = "Trust project configuration in '/project' for current and future use " +
            "across Zowe components? [y/N] ";
        const stdinTTY = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
        const stdoutTTY = Object.getOwnPropertyDescriptor(process.stdout, "isTTY");
        let config: Config;
        let reload: jest.MockedFunction<Config["reload"]>;

        beforeEach(() => {
            config = { untrustedConfigFiles: { [configPath]: warning }, untrustedConfigFilesMessage: warning } as unknown as Config;
            reload = jest.fn();
            config.reload = reload;
            jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValue({});
            jest.spyOn(process.stdout, "write").mockImplementation(() => true);
            jest.spyOn(process.stderr, "write").mockImplementation(() => true);
            Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
            Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
        });

        afterEach(() => {
            if (stdinTTY) Object.defineProperty(process.stdin, "isTTY", stdinTTY);
            else delete process.stdin.isTTY;
            if (stdoutTTY) Object.defineProperty(process.stdout, "isTTY", stdoutTTY);
            else delete process.stdout.isTTY;
        });

        function processor(daemonContext?: ConstructorParameters<typeof CommandProcessor>[0]["daemonContext"]): CommandProcessor {
            jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({ config, daemonContext } as ImperativeConfig);
            return new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_REAL_HANDLER,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy",
                config,
                daemonContext
            });
        }

        it.each([[" Yes ", true], ["no", false], ["", false], [null, false]])(
            "uses the local command response to handle %s", async (answer, trusted) => {
                const readPrompt = jest.spyOn(CliUtils, "readPrompt").mockResolvedValue(answer);
                reload.mockImplementation(async opts => {
                    expect(await opts.trustPromptFn("/project")).toBe(trusted);
                    if (trusted) {
                        jest.replaceProperty(config, "untrustedConfigFilesMessage", "");
                    }
                });
                const result = await processor().invoke({ arguments: { _: [], $0: "", valid: true }, responseFormat: "json" });
                expect(result.success).toBe(true);
                expect(result.error).toBeUndefined();
                expect(result.stderr.toString()).toBe(trusted ? "" : `Warning: ${warning}\n`);
                expect(process.stderr.write).not.toHaveBeenCalled();
                expect(readPrompt).toHaveBeenCalledWith(question, undefined);
            }
        );

        it.each(["stdin", "stdout"] as const)("does not prompt for local commands with redirected %s", async (stream) => {
            Object.defineProperty(process[stream], "isTTY", { value: false });
            const result = await processor().invoke({ arguments: { _: [], $0: "", valid: true } });
            expect(reload).not.toHaveBeenCalled();
            expect(result.success).toBe(true);
            expect(result.stderr.toString()).toContain(`Warning: ${warning}\n`);
            expect(process.stderr.write).toHaveBeenCalledWith(`Warning: ${warning}\n`);
            expect(jest.mocked(process.stderr.write).mock.invocationCallOrder[0])
                .toBeLessThan(jest.mocked(CliUtils.getOptValuesFromConfig).mock.invocationCallOrder[0]);
        });

        it("sends the prompt to the daemon client and uses the client's answer during reload", async () => {
            Object.defineProperty(process.stdin, "isTTY", { value: false });
            const socket = Object.assign(new EventEmitter(), { end: jest.fn(), write: jest.fn() });
            socket.write.mockImplementation((frame: string) => {
                if ("prompt" in JSON.parse(frame.trim())) {
                    queueMicrotask(() => socket.emit("data", Buffer.from(JSON.stringify({ stdin: "yes" }))));
                }
            });
            reload.mockImplementation(async opts => {
                expect(await opts.trustPromptFn("/project")).toBe(true);
            });
            const result = await processor({ stream: socket as any, response: { interactive: true } })
                .invoke({ arguments: { _: [], $0: "", valid: true }, responseFormat: "json" });
            expect(result.success).toBe(true);
            expect(reload).toHaveBeenCalledTimes(1);
            expect(JSON.parse(socket.write.mock.calls[0][0].trim())).toEqual({ prompt: question });
        });

        it("reloads without a prompt for non-interactive daemon clients", async () => {
            const socket = Object.assign(new EventEmitter(), { end: jest.fn(), write: jest.fn() });
            const result = await processor({ stream: socket as any, response: { interactive: false } })
                .invoke({ arguments: { _: [], $0: "", valid: true }, responseFormat: "json" });
            expect(result.success).toBe(true);
            expect(reload).toHaveBeenCalledWith({ trustPromptFn: undefined });
            const frames = socket.write.mock.calls.map(([frame]) => JSON.parse(frame.trim()));
            expect(JSON.parse(frames[0].stdout).stderr).toBe(`Warning: ${warning}\n`);
            expect(frames.some(frame => "prompt" in frame || "stderr" in frame)).toBe(false);
            expect(result.stderr.toString()).toBe(`Warning: ${warning}\n`);
        });
    });

    it("should invoke the handler and process daemon response and use the environment file", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            daemonContext: {
                response: {
                    cwd: process.cwd(),
                    env: { UNIT_TEST_ENV: "new" }
                }
            }
        });

        jest.spyOn(process, "chdir");
        const mockConfigReload = jest.fn();
        jest.spyOn(ImperativeConfig, "instance", "get").mockReturnValue({
            config: { reload: mockConfigReload }
        } as any);
        jest.spyOn(EnvFileUtils, "getEnvironmentFilePath").mockReturnValueOnce(join(__dirname, "__resources__", ".zowe.env.json"));

        const parms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };
        EnvFileUtils.setEnvironmentForApp("zowe", false);
        process.env.UNIT_TEST_ENV = "old";
        try {
            const envVarCount = Object.keys(process.env).length;
            const commandResponse: ICommandResponse = await processor.invoke(parms);
            expect(commandResponse).toBeDefined();
            expect(commandResponse).toMatchSnapshot();
            expect(process.chdir).toHaveBeenCalledTimes(1);
            if (process.platform === "win32") {
                // Test that env vars are case insensitive (Path vs PATH)
                expect(process.env.Unit_Test_Env).toBe("newer");
            } else {
                expect(process.env.UNIT_TEST_ENV).toBe("newer");
            }
            expect(Object.keys(process.env).length).toBe(envVarCount);  // Ensure that env vars were preserved
            expect(mockConfigReload).toHaveBeenCalledTimes(1);
        } finally {
            delete process.env.UNIT_TEST_ENV;
        }
    });

    it("should extract arguments not specified on invoke from a profile and merge with args", async () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
            definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        // return the "fake" args object with values from profile
        const getOptValuesSpy = jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({ color: "yellow" });

        const parms: any = {
            arguments: {
                _: ["sample", "cmd", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(getOptValuesSpy).toHaveBeenCalledTimes(1);
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should add default values if no CLI argument is specified", async () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
            definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_DEFAULT_OPT,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        // return the "fake" args object with values from profile
        jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({});

        const parms: any = {
            arguments: {
                _: ["sample", "cmd", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.stderr.toString()).toEqual("");
        expect(commandResponse.stdout.toString()).toContain("green"); // expect the handler to output the default value
        expect(commandResponse).toBeDefined();
    });

    it("should extract arguments not specified on invoke from a profile and merge with positional args", async () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
            definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_POS_OPT,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        // return the "fake" args object with values from profile
        const getOptValuesSpy = jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({ color: "yellow" });

        const parms: any = {
            arguments: {
                _: ["sample", "cmd", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(getOptValuesSpy).toHaveBeenCalledTimes(1);
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should use the value specified on the CLI positional option, if the argument is supplied in both CLI and profile", async () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
            definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_POS_OPT,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        // return the "fake" args object with values from profile
        const getOptValuesSpy = jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({ color: "yellow" });

        const parms: any = {
            arguments: {
                _: ["sample", "cmd", "banana"],
                $0: "",
                valid: true,
                color: "green"
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(getOptValuesSpy).toHaveBeenCalledTimes(1);
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should use the value specified on the CLI option, if the argument is supplied in both CLI and profile", async () => {
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
            definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy",
            config: ImperativeConfig.instance.config
        });

        // return the "fake" args object with values from profile
        const getOptValuesSpy = jest.spyOn(CliUtils, "getOptValuesFromConfig").mockReturnValueOnce({ color: "yellow" });

        const parms: any = {
            arguments: {
                _: ["sample", "cmd", "banana"],
                $0: "",
                valid: true,
                color: "green"
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(getOptValuesSpy).toHaveBeenCalledTimes(1);
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should allow us to formulate the help for a group", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMPLEX_COMMAND,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });
        const commandResponse: ICommandResponse = await processor.help(new CommandResponse({ silent: true }));
        expect(commandResponse).toBeDefined();
        expect(commandResponse).toMatchSnapshot();
    });

    it("should fail the creation of the command processor if a definition of type command has no handler", async () => {
        let error;
        try {
            new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_COMPLEX_COMMAND,
                definition: SAMPLE_COMMAND_WIH_NO_HANDLER,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });
        } catch (e) {
            error = e;
        }

        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should just include the command name if no args are present in the help when a syntax error occurs", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: [],
                $0: "",
                valid: false,
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse).toBeDefined();
        expect(commandResponse.stderr.toString()).toMatchSnapshot();
        expect(commandResponse.stdout.toString()).toMatchSnapshot();
        delete commandResponse.stderr;
        delete commandResponse.stdout;
        expect(commandResponse).toMatchSnapshot();
    });

    it("should handle a strange error type being thrown", async () => {
        // Allocate the command processor
        const processor: CommandProcessor = new CommandProcessor({
            envVariablePrefix: ENV_VAR_PREFIX,
            fullDefinition: SAMPLE_COMPLEX_COMMAND,
            definition: SAMPLE_COMMAND_REAL_HANDLER,
            helpGenerator: FAKE_HELP_GENERATOR,
            rootCommandName: SAMPLE_ROOT_COMMAND,
            commandLine: "",
            promptPhrase: "dummydummy"
        });

        const parms: any = {
            arguments: {
                _: [],
                $0: "",
                valid: true,
                throwObject: true
            },
            silent: true
        };

        const commandResponse: ICommandResponse = await processor.invoke(parms);
        expect(commandResponse.success).toBe(false);
        expect(commandResponse.stderr.toString()).toContain("Unexpected Command Error:");
        expect(commandResponse.stderr.toString()).toContain("The command indicated failure through an unexpected means.");
        expect(commandResponse.stderr.toString()).toContain("TestCmdHandler");
        expect(commandResponse.data).toMatchSnapshot();
    });

    describe("invalidSyntaxNotification", () => {
        /**
         * Gets a dummy response object for testing.
         */
        const getDummyResponseObject = (): CommandResponse => {
            return {
                data: {
                    setMessage: jest.fn(),
                    setExitCode: jest.fn()
                },
                console: {
                    error: jest.fn(),
                },
                failed: jest.fn()
            } as any;
        };

        /**
         * Gets the params for testing.
         *
         * @param doesGenerateArgs Indicate if the arguments._ array is generated.
         */
        const getParamsForTesting = (doesGenerateArgs = true): IInvokeCommandParms => {
            return {
                arguments: {
                    _: doesGenerateArgs ? ["bad", "syntax", "here"] : [],
                    $0: "banana"
                }
            };
        };

        /**
         * Shorthand for getting the string parameter sent into the response.console.error mock function
         *
         * @param mockObject The mock object to extract parameters from.
         */
        const getConsoleErrorFromMock = (mockObject: CommandResponse): string => {
            return (mockObject.console.error as jest.Mock).mock.calls[0][0];
        };

        it("should log an invalid syntax notification with no examples", () => {
            const processor: CommandProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });

            const dummyResponseObject = getDummyResponseObject();

            (processor as any).invalidSyntaxNotification(getParamsForTesting(), dummyResponseObject);

            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledTimes(1);
            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledWith("Command syntax invalid");

            expect(dummyResponseObject.failed).toHaveBeenCalled();

            expect(dummyResponseObject.console.error).toHaveBeenCalledTimes(1);

            expect(getConsoleErrorFromMock(dummyResponseObject)).toEqual(
                `\nUse "${SAMPLE_ROOT_COMMAND} bad syntax here --help" to view command description, usage, and options.`
            );
        });

        it("should log an invalid syntax notification with no arguments and no examples", () => {
            const processor: CommandProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });

            const dummyResponseObject = getDummyResponseObject();

            (processor as any).invalidSyntaxNotification(getParamsForTesting(false), dummyResponseObject);

            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledTimes(1);
            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledWith("Command syntax invalid");

            expect(dummyResponseObject.failed).toHaveBeenCalled();

            expect(dummyResponseObject.console.error).toHaveBeenCalledTimes(1);

            expect(getConsoleErrorFromMock(dummyResponseObject)).toEqual(
                `\nUse "${SAMPLE_COMMAND_DEFINITION.name} --help" to view command description, usage, and options.`
            );
        });

        it("should log an invalid syntax notification with examples", () => {
            const processor: CommandProcessor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_DEFINITION_WITH_EXAMPLES,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy"
            });

            const dummyResponseObject = getDummyResponseObject();

            (processor as any).invalidSyntaxNotification(getParamsForTesting(), dummyResponseObject);

            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledTimes(1);
            expect(dummyResponseObject.data.setMessage).toHaveBeenCalledWith("Command syntax invalid");

            expect(dummyResponseObject.failed).toHaveBeenCalled();

            expect(dummyResponseObject.console.error).toHaveBeenCalledTimes(1);

            expect(getConsoleErrorFromMock(dummyResponseObject)).toEqual(
                expect.stringContaining(
                    `Use "${SAMPLE_ROOT_COMMAND} bad syntax here --help" to view command description, usage, and options.`
                )
            );

            expect(getConsoleErrorFromMock(dummyResponseObject)).toEqual(
                expect.stringContaining(`\nExample:\n\n`)
            );

            expect(getConsoleErrorFromMock(dummyResponseObject)).toEqual(
                expect.stringContaining("$ fruit banana --banana-color green --is-spoiled false")
            );

            // If we've gotten here then all the important checks have passed, this
            // will just check that the syntax generated hasn't changed.
            expect(getConsoleErrorFromMock(dummyResponseObject)).toMatchSnapshot();
        });
    });

    describe("profiles", () => {
        let processor: CommandProcessor;

        beforeEach(async () => {
            // Create fake profile config
            await setupConfigToLoad({
                profiles: {
                    fresh: {
                        type: "banana",
                        properties: {
                            color: "green"
                        }
                    },
                    ripe: {
                        type: "banana",
                        properties: {
                            color: "yellow"
                        }
                    },
                    banana_old: {
                        type: "banana",
                        properties: {
                            color: "brown"
                        }
                    },
                },
                defaults: {
                    banana: "fresh"
                }
            });

            // Allocate the command processor
            processor = new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                definition: SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "dummydummy",
                config: ImperativeConfig.instance.config
            });
        });

        it("should find profile that matches name specified in arguments", async () => {
            const preparedArgs = await (processor as any).prepare(null, {
                "banana-profile": "ripe"
            });
            expect(preparedArgs.color).toBe("yellow");
        });

        it("should find profile with type prefix that matches name specified in arguments", async () => {
            const preparedArgs = await (processor as any).prepare(null, {
                "banana-profile": "old"
            });
            expect(preparedArgs.color).toBe("brown");
        });

        it("should find default profile that matches type", async () => {
            const preparedArgs = await (processor as any).prepare(null, {});
            expect(preparedArgs.color).toBe("green");
        });
    });

    describe("prompting", () => {
        const invokeParms: any = {
            arguments: {
                _: ["check", "for", "banana"],
                $0: "",
                valid: true
            },
            silent: true
        };
        function buildProcessor(definition: ICommandDefinition): CommandProcessor {
            return new CommandProcessor({
                envVariablePrefix: ENV_VAR_PREFIX,
                fullDefinition: SAMPLE_CMD_WITH_OPTS_AND_PROF,
                definition,
                helpGenerator: FAKE_HELP_GENERATOR,
                rootCommandName: SAMPLE_ROOT_COMMAND,
                commandLine: "",
                promptPhrase: "please"
            });
        }

        it("should prompt for missing positional with string type", async () => {
            // Allocate the command processor
            const processor = buildProcessor(SAMPLE_COMMAND_REAL_HANDLER_WITH_POS_OPT);

            const promptMock = jest.fn().mockResolvedValue("yellow");
            jest.spyOn(CommandResponse.prototype, "console", "get").mockReturnValueOnce({
                prompt: promptMock
            } as any);

            invokeParms.arguments.color = "please";
            const commandResponse: ICommandResponse = await processor.invoke(invokeParms);
            expect(commandResponse).toBeDefined();
            expect(promptMock).toHaveBeenCalledTimes(1);
            expect(promptMock.mock.calls[0][0]).toContain(`Please enter "color"`);
            expect(invokeParms.arguments.color).toBe("yellow");
        });

        it("should prompt for missing positional with array type", async () => {
            // Allocate the command processor
            const processor = buildProcessor({
                ...SAMPLE_COMMAND_REAL_HANDLER_WITH_POS_OPT,
                positionals: [
                    {
                        name: "color",
                        type: "array",
                        description: "The banana colors.",
                        required: true
                    }
                ],
            });

            const promptMock = jest.fn().mockResolvedValue("yellow brown");
            jest.spyOn(CommandResponse.prototype, "console", "get").mockReturnValueOnce({
                prompt: promptMock
            } as any);

            invokeParms.arguments.color = ["please"];
            const commandResponse: ICommandResponse = await processor.invoke(invokeParms);
            expect(commandResponse).toBeDefined();
            expect(promptMock).toHaveBeenCalledTimes(1);
            expect(promptMock.mock.calls[0][0]).toContain(`Please enter "color"`);
            expect(invokeParms.arguments.color).toEqual(["yellow", "brown"]);
        });

        it("should prompt for missing option with string type", async () => {
            // Allocate the command processor
            const processor = buildProcessor(SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT);

            const promptMock = jest.fn().mockResolvedValue("yellow");
            jest.spyOn(CommandResponse.prototype, "console", "get").mockReturnValueOnce({
                prompt: promptMock
            } as any);

            invokeParms.arguments.color = "please";
            const commandResponse: ICommandResponse = await processor.invoke(invokeParms);
            expect(commandResponse).toBeDefined();
            expect(promptMock).toHaveBeenCalledTimes(1);
            expect(promptMock.mock.calls[0][0]).toContain(`Please enter "color"`);
            expect(invokeParms.arguments.color).toBe("yellow");
        });

        it("should prompt for missing option with array type", async () => {
            // Allocate the command processor
            const processor = buildProcessor({
                ...SAMPLE_COMMAND_REAL_HANDLER_WITH_OPT,
                options: [
                    {
                        name: "color",
                        type: "array",
                        description: "The banana colors.",
                        required: true
                    }
                ],
            });

            const promptMock = jest.fn().mockResolvedValue("yellow brown");
            jest.spyOn(CommandResponse.prototype, "console", "get").mockReturnValueOnce({
                prompt: promptMock
            } as any);

            invokeParms.arguments.color = ["please"];
            const commandResponse: ICommandResponse = await processor.invoke(invokeParms);
            expect(commandResponse).toBeDefined();
            expect(promptMock).toHaveBeenCalledTimes(1);
            expect(promptMock.mock.calls[0][0]).toContain(`Please enter "color"`);
            expect(invokeParms.arguments.color).toEqual(["yellow", "brown"]);
        });
    });
});
