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

import { ICommandDefinition } from "./doc/ICommandDefinition";
import { BackendResolver } from "./BackendResolver";
import { CommandUtils } from "./utils/CommandUtils";
import { Arguments } from "yargs";
import { ICommandValidatorResponse } from "./doc/response/response/ICommandValidatorResponse";
import { ICommandHandler } from "./doc/handler/ICommandHandler";
import { couldNotInstantiateCommandHandler, unexpectedCommandError } from "../../messages";
import { SharedOptions } from "./utils/SharedOptions";
import { IImperativeError, ImperativeError } from "../../error";
import { SyntaxValidator } from "./syntax/SyntaxValidator";
import { IHelpGenerator } from "./help/doc/IHelpGenerator";
import { CommandResponse } from "./response/CommandResponse";
import { ICommandResponse } from "./doc/response/response/ICommandResponse";
import { Logger } from "../../logger";
import { IInvokeCommandParms } from "./doc/parms/IInvokeCommandParms";
import { ICommandProcessorParms } from "./doc/processor/ICommandProcessorParms";
import { ImperativeExpect } from "../../expect";
import { inspect, InspectOptions } from "util";
import { EnvFileUtils, ImperativeConfig, TextUtils } from "../../utilities";
import * as nodePath from "path";
import * as os from "os";
import * as stream from "stream";
import { ICommandHandlerRequire } from "./doc/handler/ICommandHandlerRequire";
import { IHandlerParameters } from "../../cmd";
import { ChainedHandlerService } from "./ChainedHandlerUtils";
import { Constants } from "../../constants";
import { ICommandArguments } from "./doc/args/ICommandArguments";
import { CliUtils } from "../../utilities/src/CliUtils";
import { WebHelpManager } from "./help/WebHelpManager";
import { Config } from "../../config/src/Config";
import { ConfigUtils } from "../../config/src/ConfigUtils";
import { ConfigConstants } from "../../config/src/ConfigConstants";
import { IDaemonContext } from "../../imperative/src/doc/IDaemonContext";
import { Censor } from "../../censor/src/Censor";
import { EnvironmentalVariableSettings } from "../../imperative/src/env/EnvironmentalVariableSettings";
import { ConnectionPropsForSessCfg } from "../../rest/src/session/ConnectionPropsForSessCfg";
import { ISession } from "../../rest/src/session/doc/ISession";

/** State shared only within one invocation, including when a daemon reuses the processor. */
interface IInvocation {
    definition: ICommandDefinition;
    backend?: IHandlerParameters["backend"];
    params?: IInvokeCommandParms;
}

/**
 * Internal interface for the command processor that is used by the CLI for `--show-inputs-only`
 * @interface IResolvedArgsResponse
 */
interface IResolvedArgsResponse {

    /**
     * All command values
     * @type {ICommandArguments}
     * @memberof IResolvedArgsResponse
     */
    commandValues?: ICommandArguments;

    /**
     * The profiles that are required
     * @type {string[]}
     * @memberof IResolvedArgsResponse
     */
    requiredProfiles?: string[];

    /**
     * The profiles that are optional
     * @type {string[]}
     * @memberof IResolvedArgsResponse
     */
    optionalProfiles?: string[];

    /**
     * Location of the profiles
     * @type {string[]}
     * @memberof IResolvedArgsResponse
     */
    locations?: string[];

    /** Warnings keyed by the path of each project config ignored during discovery. */
    untrustedConfigFiles?: Record<string, string>;

    /**
     * @type {string}
     * @memberof IResolvedArgsResponse
     */
    authenticationType?: string;

    /**
     * @type {string}
     * @memberof IResolvedArgsResponse
     */
    authTypeOrder?: string;
}

/**
 * The command processor for imperative - accepts the command definition for the command being issued (and a pre-built)
 * response object and validates syntax, loads profiles, instantiates handlers, & invokes the handlers.
 * @export
 * @class CommandProcessor
 */
export class CommandProcessor {
    /**
     * The error tag for imperative errors.
     * @private
     * @static
     * @type {string}
     * @memberof CommandProcessor
     */
    private static readonly ERROR_TAG: string = "Command Processor Error:";
    /**
     * The root command name of the CLI (specified in the Imperative Configuration document)
     * @private
     * @type {string}
     * @memberof CommandProcessor
     */
    private mCommandRootName: string;
    /**
     * The command line.
     * @private
     * @type {string}
     * @memberof CommandProcessor
     */
    private mCommandLine: string;
    /**
     * Environmental variable name prefix used to construct configuration environmental variables.
     * @private
     * @type {string}
     * @memberof CommandProcessor
     */
    private mEnvVariablePrefix: string;

    /**
     * The phrase used to indicate the user wants to enter the value of an argument in a hidden text prompt
     * @private
     * @type {string}
     * @memberof CommandProcessor
     */
    private mPromptPhrase: string;
    /**
     * The command definition node for the command being executed.
     * @private
     * @type {ICommandDefinition}
     * @memberof CommandProcessor
     */
    private mDefinition: ICommandDefinition;
    /**
     * The full command definition contains all parents/ancestors of the command being executed.
     * @private
     * @type {ICommandDefinition}
     * @memberof CommandProcessor
     */
    private mFullDefinition: ICommandDefinition;
    /**
     * The help generator to use - normally passed the default generator.
     * @private
     * @type {IHelpGenerator}
     * @memberof CommandProcessor
     */
    private mHelpGenerator: IHelpGenerator;
    /**
     * Imperative Logger instance for logging from the command processor.
     * @private
     * @type {Logger}
     * @memberof CommandProcessor
     */
    private mLogger: Logger = Logger.getImperativeLogger();
    /**
     * Config object used to load profiles from active config layers.
     * @private
     * @type {Config}
     * @memberof CommandProcessor
     */
    private mConfig: Config;
    /**
     * The context object defined when in daemon mode.
     * @private
     * @type {IDaemonContext}
     * @memberof CommandProcessor
     */
    private mDaemonContext?: IDaemonContext;

    /**
     * Creates an instance of CommandProcessor.
     * @param {ICommandProcessorParms} params - See the interface for details.
     * @memberof CommandProcessor
     */
    constructor(params: ICommandProcessorParms) {
        ImperativeExpect.toNotBeNullOrUndefined(params, `${CommandProcessor.ERROR_TAG} No parameters supplied to constructor.`);
        this.mDefinition = params.definition;
        ImperativeExpect.toNotBeNullOrUndefined(this.mDefinition, `${CommandProcessor.ERROR_TAG} No command definition supplied.`);
        this.mFullDefinition = params.fullDefinition == null ? this.mDefinition : params.fullDefinition;
        this.mHelpGenerator = params.helpGenerator;
        ImperativeExpect.toNotBeNullOrUndefined(this.mHelpGenerator, `${CommandProcessor.ERROR_TAG} No help generator supplied.`);
        if (this.mDefinition.type === "command" && this.mDefinition.chainedHandlers == null) {
            ImperativeExpect.keysToBeDefinedAndNonBlank(this.mDefinition, ["handler"], `${CommandProcessor.ERROR_TAG} ` +
                `The definition supplied is of type "command", ` +
                `but no handler was specified.`);
        }
        this.mCommandRootName = params.rootCommandName;
        this.mCommandLine = params.commandLine;
        this.mEnvVariablePrefix = params.envVariablePrefix;
        this.mPromptPhrase = params.promptPhrase;
        this.mConfig = params.config;
        this.mDaemonContext = params.daemonContext;
        ImperativeExpect.keysToBeDefinedAndNonBlank(params, ["promptPhrase"], `${CommandProcessor.ERROR_TAG} No prompt phrase supplied.`);
        ImperativeExpect.keysToBeDefinedAndNonBlank(params, ["rootCommandName"], `${CommandProcessor.ERROR_TAG} No root command supplied.`);
        ImperativeExpect.keysToBeDefinedAndNonBlank(params, ["envVariablePrefix"], `${CommandProcessor.ERROR_TAG} No ENV variable prefix supplied.`);
        // TODO - check if the command definition passed actually exists within the full command definition tree passed
    }

    /**
     * Accessor for the root command name
     * @readonly
     * @type {string}
     * @memberof CommandProcessor
     */
    get rootCommand(): string {
        return this.mCommandRootName;
    }

    /**
     * Accessor for the command line
     * @readonly
     * @type {string}
     * @memberof CommandProcessor
     */
    get commandLine(): string {
        return this.mCommandLine;
    }

    /**
     * Accessor for the environment variable prefix
     * @readonly
     * @type {string}
     * @memberof CommandProcessor
     */
    get envVariablePrefix(): string {
        return this.mEnvVariablePrefix;
    }

    /**
     * Accessor for the prompt phrase
     * @readonly
     * @type {string}
     * @memberof CommandProcessor
     */
    get promptPhrase(): string {
        return this.mPromptPhrase;
    }

    /**
     * Accessor for the help generator passed to this instance of the command processor
     * @readonly
     * @type {IHelpGenerator}
     * @memberof CommandProcessor
     */
    get helpGenerator(): IHelpGenerator {
        return this.mHelpGenerator;
    }

    /**
     * Accessor for the app config
     * @readonly
     * @type {Config}
     * @memberof CommandProcessor
     */
    get config(): Config {
        return this.mConfig;
    }

    /**
     * Obtain a copy of the command definition
     * @return {ICommandDefinition}: The Zowe Commands definition document.
     */
    get definition(): ICommandDefinition {
        return JSON.parse(JSON.stringify(this.mDefinition));
    }

    /**
     * Obtain a copy of the command definition
     * @return {ICommandDefinition}: The Zowe Commands definition document.
     */
    get fullDefinition(): ICommandDefinition {
        return JSON.parse(JSON.stringify(this.mFullDefinition));
    }

    /**
     * Generates the help for the command definition passed.
     * @param {CommandResponse} response - The command response object
     * @memberof CommandProcessor
     */
    public help(response: CommandResponse): ICommandResponse {
        ImperativeExpect.toNotBeNullOrUndefined(response, `${CommandProcessor.ERROR_TAG} help(): No command response object supplied.`);
        this.log.info(`Building help text for command "${this.definition.name}"...`);
        const help: string = this.helpGenerator.buildHelp();
        response.data.setObj(help);
        response.console.log(Buffer.from(help));
        response.data.setMessage(`The help was constructed for command: ${this.mDefinition.name}.`);
        return this.finishResponse(response);
    }

    /**
     * Generates the help for the command definition passed.
     * @param {string} inContext - Name of page for group/command to jump to
     * @param {CommandResponse} response - The command response object
     * @memberof CommandProcessor
     */
    public webHelp(inContext: string, response: CommandResponse): ICommandResponse {
        ImperativeExpect.toNotBeNullOrUndefined(response, `${CommandProcessor.ERROR_TAG} help(): No command response object supplied.`);
        this.log.info(`Launching web help for command "${this.definition.name}"...`);
        try {
            WebHelpManager.instance.openHelp(inContext, response);
            response.data.setMessage(`The web help was launched for command: ${this.definition.name}`);
        } catch (err) {
            this.log.error(err);
            response.console.error(err);
            response.failed();
            response.setError({ msg: err.message, stack: err.stack });
        }
        return this.finishResponse(response);
    }

    /**
     * Validates the input arguments/options for the command (Performs additional validation outside of what Yargs
     * already provides - ideally, we would like to maintain control over all errors and messages for consistency).
     * @param {ICommandArguments} commandArguments: The input command arguments from the command line.
     * @param {CommandResponse} responseObject: Response object to print.
     * @return {Promise<ICommandValidatorResponse>}: Promise to be fulfilled when validation is complete.
     */
    public async validate(commandArguments: ICommandArguments, responseObject: CommandResponse): Promise<ICommandValidatorResponse> {
        ImperativeExpect.toNotBeNullOrUndefined(commandArguments, `${CommandProcessor.ERROR_TAG} validate(): No command arguments supplied.`);
        ImperativeExpect.toNotBeNullOrUndefined(responseObject, `${CommandProcessor.ERROR_TAG} validate(): No response object supplied.`);
        this.log.info(`Performing syntax validation for command "${this.definition.name}"...`);
        return new SyntaxValidator(this.mDefinition, this.mFullDefinition).validate(responseObject, commandArguments);
    }

    /**
     * Invoke the command handler. Locates and requires the module specified by the command definition document,
     * creates a new object, creates a response object, and invokes the handler. The handler is responsible for
     * fulfilling the promise when complete.
     * @param {IInvokeCommandParms} params - The parameters passed to the invoke function
     * @return {Promise<ICommandResponse>} - The promise that is fulfilled. A rejection if the promise indicates a
     * truly exceptional condition (should not occur).
     */
    public async invoke(params: IInvokeCommandParms): Promise<ICommandResponse> {

        // Ensure parameters are correct
        ImperativeExpect.toNotBeNullOrUndefined(params,
            `${CommandProcessor.ERROR_TAG} invoke(): No parameters supplied.`);
        ImperativeExpect.toNotBeNullOrUndefined(params.arguments,
            `${CommandProcessor.ERROR_TAG} invoke(): No command arguments supplied.`);
        params.responseFormat = params.responseFormat == null ? "default" : params.responseFormat;
        const responseOptions: string[] = ["default", "json"];
        ImperativeExpect.toBeOneOf(params.responseFormat, responseOptions,
            `${CommandProcessor.ERROR_TAG} invoke(): Response format must be one of the following: ${responseOptions.join(",")}`);
        ImperativeExpect.toBeAnArray(params.arguments._,
            `${CommandProcessor.ERROR_TAG} invoke(): The command arguments object supplied does not contain an array of args.`);
        if (this.definition.chainedHandlers == null) {
            ImperativeExpect.toNotBeNullOrUndefined(this.definition.handler,
                `${CommandProcessor.ERROR_TAG} invoke(): Cannot invoke the command "${this.definition.name}"` +
                `. It has no handler and no chained handlers.`);
            ImperativeExpect.toNotBeEqual(this.definition.handler.trim(), "",
                `${CommandProcessor.ERROR_TAG} invoke(): Cannot invoke the handler for command "${this.definition.name}". The handler is blank.`);
        }

        const invocation: IInvocation = { definition: this.definition, params };
        const backendAware = !!invocation.definition.profile?.backend;
        // Defer profile lookups until selection, including after a daemon reload.
        Censor.setCensoredOptions({
            profiles: ImperativeConfig.instance.loadedConfig?.profiles,
            config: backendAware ? undefined : ImperativeConfig.instance.config,
            commandDefinition: this.definition,
            commandArguments: params.arguments
        });
        Censor.setCommandArguments(params.arguments);

        const prepareResponse = this.constructResponseObject(params);
        prepareResponse.succeeded();

        // Prepare for command processing - load profiles, stdin, etc.
        let preparedArgs: ICommandArguments;
        try {
            // Build the response object, base args object, and the entire array of options for this command
            // Assume that the command succeed, it will be marked otherwise under the appropriate failure conditions
            if (this.mDaemonContext?.response != null) {
                // NOTE(Kelosky): we adjust `cwd` and do not restore it, so that multiple simultaneous requests from the same
                // directory will operate without unexpected chdir taking place.  Multiple simultaneous requests from different
                // directories may cause unpredictable results
                if (this.mDaemonContext.response.cwd != null) {
                    process.chdir(this.mDaemonContext.response.cwd);
                }

                // Define environment variables received from daemon
                if (this.mDaemonContext.response.env != null) {
                    for (const envVarName of Object.keys(process.env)) {
                        if (envVarName.startsWith(`${this.mEnvVariablePrefix}_`)) {
                            delete process.env[envVarName];
                        }
                    }
                    // Load new environment variables
                    for (const [k, v] of Object.entries(this.mDaemonContext.response.env)) {
                        process.env[k] = v;
                    }
                    // Load environment variables from env file
                    EnvFileUtils.resetEnvironmentForApp();
                }
            }

            const daemonRequest = this.mDaemonContext?.response;
            const cliConfig = ImperativeConfig.instance.config;
            // Local startup already loaded usable configs. Retry discovery when it skipped any files.
            const retrySkippedFiles = cliConfig === this.mConfig && Object.keys(cliConfig?.untrustedConfigFiles ?? {}).length > 0;
            const interactive = !params.silent && (daemonRequest
                ? daemonRequest.interactive === true && this.mDaemonContext.stream != null
                : process.stdin.isTTY && process.stdout.isTTY);
            if (daemonRequest || retrySkippedFiles && interactive) {
                await cliConfig?.reload({
                    trustPromptFn: interactive ? dir => CommandProcessor.promptForConfigTrust(prepareResponse, dir) : undefined
                });
                Censor.setCensoredOptions({
                    profiles: ImperativeConfig.instance.loadedConfig?.profiles,
                    config: backendAware ? undefined : cliConfig,
                    commandDefinition: this.definition,
                    commandArguments: params.arguments
                });
            }

            const trustMessage = (this.mConfig ?? cliConfig)?.untrustedConfigFilesMessage;
            if (trustMessage) {
                prepareResponse.console.error(`Warning: ${trustMessage}`);
            }

            if (!backendAware) this.logInvocation(params, invocation.definition);
            preparedArgs = await this.prepare(prepareResponse, params.arguments, invocation);
        } catch (prepareErr) {

            // Indicate that the command has failed
            prepareResponse.failed();

            // Construct the main error header/message
            const err: string = `${prepareErr.message || "Internal Error: No cause message present."}`;
            this.log.error(err);
            prepareResponse.data.setMessage(err);
            prepareResponse.console.errorHeader("Command Preparation Failed");
            prepareResponse.console.error(err);

            // Start constructing the error object for the response
            const impErr: IImperativeError = {
                msg: err
            };

            if (backendAware && prepareErr.errorCode) impErr.errorCode = prepareErr.errorCode;

            // If details are present and of type "string", output the additional details
            if ((prepareErr as ImperativeError).details != null &&
                (prepareErr as ImperativeError).details.additionalDetails != null
                && typeof (prepareErr as ImperativeError).details.additionalDetails === "string") {
                prepareResponse.console.errorHeader("Error Details");
                prepareResponse.console.error((prepareErr as ImperativeError).details.additionalDetails);
                impErr.additionalDetails = (prepareErr as ImperativeError).details.additionalDetails;
            }

            // Set the error response object and finish the command response
            prepareResponse.setError(impErr);
            return this.finishResponse(prepareResponse);
        }

        // Recreate the response object with the update params from prepare.
        params.arguments = preparedArgs;
        Censor.setCommandArguments(preparedArgs);
        const { definition, backend } = invocation;
        const response = this.constructResponseObject(params, definition);
        response.succeeded();
        response.bufferStderr(prepareResponse.bufferedStderr);

        // prompt the user for any requested fields
        if (this.promptPhrase != null) {
            try {
                // prompt for any requested positionals
                if (definition.positionals != null && definition.positionals.length > 0) {
                    for (const positional of definition.positionals) {
                        // convert if positional is an array designated by "..."
                        const positionalName = positional.name.replace("...", "");
                        // check if value provided
                        if (preparedArgs[positionalName] != null) {
                            // string processing
                            if (typeof preparedArgs[positionalName] === "string" &&
                                preparedArgs[positionalName].toUpperCase() === this.promptPhrase.toUpperCase()) {
                                // prompt has been requested for a positional
                                this.log.debug("Prompting for positional %s which was requested by passing the value %s",
                                    positionalName, this.promptPhrase);
                                preparedArgs[positionalName] =
                                    await response.console.prompt(`"${positionalName}" Description: ` +
                                        `${positional.description}\nPlease enter "${positionalName}":`,
                                    { hideText: true, secToWait: 0 });
                            }
                            // array processing
                            else if (preparedArgs[positionalName] != null &&
                                Array.isArray(preparedArgs[positionalName]) &&
                                preparedArgs[positionalName][0] != null &&
                                typeof preparedArgs[positionalName][0] === "string" &&
                                preparedArgs[positionalName][0].toUpperCase() === this.promptPhrase.toUpperCase()) {
                                // prompt has been requested for a positional
                                this.log.debug("Prompting for positional %s which was requested by passing the value %s",
                                    preparedArgs[positionalName][0], this.promptPhrase);
                                preparedArgs[positionalName][0] =
                                    await response.console.prompt(`"${positionalName}" Description: ` +
                                        `${positional.description}\nPlease enter "${positionalName}":`,
                                    { hideText: true, secToWait: 0 });
                                // prompting enters as string but need to place it in array

                                const array = preparedArgs[positionalName][0].split(" ");
                                preparedArgs[positionalName] = array;
                            }
                        }
                    }
                }
                // prompt for any requested --options
                if (definition.options != null && definition.options.length > 0) {
                    for (const option of definition.options) {
                        // check if value provided
                        if (preparedArgs[option.name] != null) {
                            // string processing
                            if (typeof preparedArgs[option.name] === "string" &&
                                preparedArgs[option.name].toUpperCase() === this.promptPhrase.toUpperCase()) {
                                // prompt has been requested for an --option
                                this.log.debug("Prompting for option %s which was requested by passing the value %s",
                                    option.name, this.promptPhrase);
                                preparedArgs[option.name] =
                                    await response.console.prompt(`"${option.name}" Description: ` +
                                        `${option.description}\nPlease enter "${option.name}":`,
                                    { hideText: true, secToWait: 0 });
                                const camelCase = CliUtils.getOptionFormat(option.name).camelCase;
                                preparedArgs[camelCase] = preparedArgs[option.name];
                                if (option.aliases != null) {
                                    for (const alias of option.aliases) {
                                        // set each alias of the args object as well
                                        preparedArgs[alias] = preparedArgs[option.name];
                                    }
                                }
                            }
                            // array processing
                            else if (Array.isArray(preparedArgs[option.name]) &&
                                preparedArgs[option.name][0] != null &&
                                typeof preparedArgs[option.name][0] === "string" &&
                                preparedArgs[option.name][0].toUpperCase() === this.promptPhrase.toUpperCase()) {
                                // prompt has been requested for an --option
                                this.log.debug("Prompting for option %s which was requested by passing the value %s",
                                    option.name, this.promptPhrase);
                                preparedArgs[option.name][0] =
                                    await response.console.prompt(`"${option.name}" Description: ` +
                                        `${option.description}\nPlease enter "${option.name}":`,
                                    { hideText: true, secToWait: 0 });

                                const array = preparedArgs[option.name][0].split(" ");
                                preparedArgs[option.name] = array;
                                const camelCase = CliUtils.getOptionFormat(option.name).camelCase;
                                preparedArgs[camelCase] = preparedArgs[option.name];
                                if (option.aliases != null) {
                                    for (const alias of option.aliases) {
                                        // set each alias of the args object as well
                                        preparedArgs[alias] = preparedArgs[option.name];
                                    }
                                }
                            }
                        }
                    }
                }
            } catch (e) {
                const errMsg: string = `Unexpected prompting error`;
                const errReason: string = errMsg + ": " + e.message + e.stack;
                this.log.error(`Prompting for command "${definition.name}" has failed unexpectedly: ${errReason}`);
                response.data.setMessage(errReason);
                response.console.errorHeader(errMsg);
                response.console.error(e.message);
                response.setError({
                    msg: errMsg,
                    additionalDetails: e.message
                });
                response.failed();
                return this.finishResponse(response);
            }
        }

        Censor.setCommandArguments(preparedArgs);

        // Validate that the syntax is correct for the command
        let validator: ICommandValidatorResponse;
        try {
            validator = await this.validate(preparedArgs, response);
        } catch (e) {
            const errMsg: string = `Unexpected syntax validation error`;
            const errReason: string = errMsg + ": " + e.message;
            this.log.error(`Validation for command "${definition.name}" has failed unexpectedly: ${errReason}`);
            response.data.setMessage(errReason);
            response.console.errorHeader(errMsg);
            response.console.error(e.message);
            response.setError({
                msg: errMsg,
                additionalDetails: e.message
            });
            response.failed();
            return this.finishResponse(response);
        }

        // Check if the syntax is valid - if not return immediately.
        if (!validator.valid) {
            this.invalidSyntaxNotification(params, response);
            return this.finishResponse(response);
        }

        // Invoke the handler
        this.log.info(`Invoking process method of handler for "${this.mDefinition.name}" command.`);

        if (definition.handler != null) {
            // single handler - no chained handlers
            const handler: ICommandHandler = this.attemptHandlerLoad(response, definition.handler);
            if (handler == null) {
                // if the handler load failed
                return this.finishResponse(response);
            }

            const handlerParms: IHandlerParameters = {
                response,
                arguments: preparedArgs,
                positionals: preparedArgs._,
                definition,
                ...backend && { backend },
                fullDefinition: this.fullDefinition,
                stdin: this.getStdinStream()
            };
            try {
                if (handlerParms.arguments.showInputsOnly) {
                    this.showInputsOnly(handlerParms);
                } else {
                    await handler.process(handlerParms);
                }
            } catch (processErr) {

                this.handleHandlerError(processErr, response, definition.handler);

                CliUtils.showMsgWhenDeprecated(handlerParms);

                // Return the failed response to the caller
                return this.finishResponse(response);
            }

            this.log.info(`Handler for command "${definition.name}" succeeded.`);
            response.succeeded();
            response.endProgressBar();

            CliUtils.showMsgWhenDeprecated(handlerParms);

            // Return the response to the caller
            return this.finishResponse(response);

        } else if (definition.chainedHandlers != null) {
            // chained handlers - no single handler
            const chainedResponses: any[] = [];

            let chainedResponse: CommandResponse;

            let bufferedStdOut = Buffer.from([]);
            let bufferedStdErr = response.bufferedStderr;
            if (preparedArgs.showInputsOnly) {
                this.showInputsOnly({
                    response,
                    arguments: preparedArgs,
                    positionals: preparedArgs._,
                    definition,
                    ...backend && { backend },
                    fullDefinition: this.fullDefinition,
                    stdin: this.getStdinStream()
                });
                response.succeeded();
                response.endProgressBar();
                return this.finishResponse(response);
            } else {
                this.log.debug("Attempting to invoke %d chained handlers for command: '%s'", definition.chainedHandlers.length,
                    definition.name);
                for (let chainedHandlerIndex = 0; chainedHandlerIndex < definition.chainedHandlers.length; chainedHandlerIndex++) {
                    const chainedHandler = definition.chainedHandlers[chainedHandlerIndex];
                    this.log.debug("Loading chained handler '%s' (%d of %d)",
                        chainedHandler.handler, chainedHandlerIndex + 1, definition.chainedHandlers.length);
                    const handler: ICommandHandler = this.attemptHandlerLoad(response, chainedHandler.handler);
                    if (handler == null) {
                        // if the handler load failed
                        this.log.fatal("failed to load a chained handler! aborting chained handler sequence.");
                        return this.finishResponse(response);
                    }
                    this.log.debug("Constructing new response object for handler '%s': silent?: %s. json?: %s",
                        chainedHandler.handler, chainedHandler.silent + "", params.arguments[Constants.JSON_OPTION] + "");
                    chainedResponse = this.constructResponseObject({
                        arguments: params.arguments,
                        silent: chainedHandler.silent,
                        responseFormat: params.arguments[Constants.JSON_OPTION] ? "json" : "default"
                    }, definition);

                    // make sure the new chained response preserves output
                    chainedResponse.bufferStdout(bufferedStdOut);
                    chainedResponse.bufferStderr(bufferedStdErr);

                    try {
                        await handler.process({
                            response: chainedResponse,
                            arguments: ChainedHandlerService.getArguments(
                                this.mCommandRootName,
                                definition.chainedHandlers,
                                chainedHandlerIndex,
                                chainedResponses,
                                preparedArgs,
                                this.log
                            ),
                            positionals: preparedArgs._,
                            definition: backend ? JSON.parse(JSON.stringify(definition)) : this.definition,
                            ...backend && { backend },
                            fullDefinition: this.fullDefinition,
                            stdin: this.getStdinStream(),
                            isChained: true
                        });
                        const builtResponse = chainedResponse.buildJsonResponse();
                        chainedResponses.push(builtResponse.data);
                        // save the stdout and stderr to pass to the next chained handler (if any)
                        bufferedStdOut = builtResponse.stdout;
                        bufferedStdErr = builtResponse.stderr;
                    } catch (processErr) {
                        this.handleHandlerError(processErr, chainedResponse, chainedHandler.handler);

                        // Return the failed response to the caller
                        return this.finishResponse(chainedResponse);
                    }
                }
            }
            this.log.info(`Chained handlers for command "${definition.name}" succeeded.`);
            response.succeeded();
            response.endProgressBar();

            // Return the response to the caller
            return this.finishResponse(chainedResponse);
        }

    }

    /**
     * Print parameters in place for --dry-run in effect
     * @private
     * @param {IHandlerParameters} commandParameters
     * @returns
     * @memberof CommandProcessor
     */
    private showInputsOnly(commandParameters: IHandlerParameters) {

        /**
         * Determine if we should display secure values.  If the ENV variable is set to true,
         * then we will display the secure values.  If the ENV variable is set to false,
         * then we will display the non-secure values.
         *                                                             - GitHub Copilot AI
         */
        let showSecure = false;

        // ZOWE_SHOW_SECURE_ARGS
        const SECRETS_ENV = `${ImperativeConfig.instance.envVariablePrefix}${EnvironmentalVariableSettings.ENV_SHOW_SECURE_SUFFIX}`;
        const env = EnvironmentalVariableSettings.read(ImperativeConfig.instance.envVariablePrefix).showSecureArgs.value.toUpperCase();

        if (env === "TRUE" || env === "1") {
            showSecure = true;
        }

        /**
         * Begin building response object
         */
        const showInputsOnly: IResolvedArgsResponse =
        {
            commandValues: {} as ICommandArguments
        };

        const sessCfg: ISession = {};
        ConnectionPropsForSessCfg.resolveSessCfgProps(sessCfg, commandParameters.arguments);
        showInputsOnly.authenticationType = sessCfg.type;
        showInputsOnly.authTypeOrder = sessCfg.authTypeOrder.toString();

        /**
         * Append profile information
         */
        showInputsOnly.requiredProfiles = commandParameters.definition.profile?.required;
        showInputsOnly.optionalProfiles = commandParameters.definition.profile?.optional;
        showInputsOnly.locations = [];

        const configSecureProps: string[] = [];

        /**
         * Need to get the secure properties from the config
         */
        const combinedProfiles = [ ...showInputsOnly.requiredProfiles ?? [], ...showInputsOnly.optionalProfiles ?? [] ];
        combinedProfiles.forEach((profile) => {
            const name = ConfigUtils.getActiveProfileName(profile, commandParameters.arguments); // get profile name
            const props = this.mConfig?.api.secure.securePropsForProfile(name) ?? []; // get secure props
            for (const propName of props) {
                configSecureProps.push(...Object.values(CliUtils.getOptionFormat(propName))); // add multiple cases to list
            }
        });

        /**
         * Construct a Set of secure fields from Zowe Team Config API.
         */
        const secureInputs: Set<string> = new Set([...configSecureProps]);
        let censored = false;


        /**
         * Only attempt to show the input if it is in the command definition
         */
        for (let i = 0; i < commandParameters.definition.options?.length; i++) {
            const name = commandParameters.definition.options[i].name;

            if (commandParameters.arguments[name] != null) {

                if (showSecure || !secureInputs.has(name)) {
                    showInputsOnly.commandValues[name] = commandParameters.arguments[name];
                } else {
                    showInputsOnly.commandValues[name] = ConfigConstants.SECURE_VALUE;
                    censored = true;
                }
            }
        }

        /**
         * Add profile location info
         */
        this.mConfig?.layers.forEach((layer) => {
            if (layer.exists) {
                showInputsOnly.locations.push(layer.path);
            }
        });
        const untrustedConfigFiles = this.mConfig?.untrustedConfigFiles;
        if (untrustedConfigFiles && Object.keys(untrustedConfigFiles).length > 0) {
            showInputsOnly.untrustedConfigFiles = untrustedConfigFiles;
        }

        /**
         * Show warning if we censored output and we were not instructed to show secure values
         */
        if (censored && !showSecure) {
            commandParameters.response.console.errorHeader("Some inputs are not displayed");
            commandParameters.response.console.error(
                `Inputs below may be displayed as '${ConfigConstants.SECURE_VALUE}'. ` +
                `Properties identified as secure fields are not displayed by default.\n\n` +
                `Set the environment variable ` +
                `${SECRETS_ENV} to 'true' to display secure values in plain text.\n`);
        }

        /**
         * Show the inputs
         */
        commandParameters.response.console.log(TextUtils.prettyJson(showInputsOnly).trim());
        commandParameters.response.data.setObj(showInputsOnly);

        return;
    }

    /**
     * This function outputs the final help text when a syntax validation occurs
     * in {@link CommandProcessor#invoke}
     *
     * @param params   The parameters passed to {@link CommandProcessor#invoke}
     * @param response The response object to output information to.
     */
    private invalidSyntaxNotification(params: IInvokeCommandParms, response: CommandResponse) {
        this.log.error(`Syntax for command "${this.mDefinition.name}" is invalid.`);
        response.data.setMessage("Command syntax invalid");
        response.failed();
        let finalHelp: string = "";

        // Display the first example on error
        if (this.mDefinition.examples && this.mDefinition.examples.length > 0) {
            let exampleText = TextUtils.wordWrap(`- ${this.mDefinition.examples[0].description}:\n\n`, undefined, " ");
            exampleText += `      $ ${
                this.rootCommand
            } ${
                CommandUtils.getFullCommandName(this.mDefinition, this.mFullDefinition)
            } ${
                this.mDefinition.examples[0].options
            }\n`;

            finalHelp += `\nExample:\n\n${exampleText}`;
        }

        if (params.arguments._.length > 0) {
            finalHelp += `\nUse "${this.rootCommand} ${params.arguments._.join(" ")} --help" to view command description, usage, and options.`;
        } else {
            finalHelp += `\nUse "${this.mDefinition.name} --help" to view command description, usage, and options.`;
        }
        response.console.error(finalHelp);
    }

    private logInvocation(params: IInvokeCommandParms, definition: ICommandDefinition): void {
        const commandLine = Censor.censorCommandLine(ImperativeConfig.instance.commandLine || this.commandLine, params.arguments);
        this.log.info(`Invoking command "${definition.name}"...`);
        this.log.info(`Command issued:\n\n${TextUtils.prettyJson(this.rootCommand + " " + commandLine)}`);
        this.log.trace(`Invoke parameters:\n${this.censoredInspect(params, { depth: null })}`);
        this.log.trace(`Command definition:\n${inspect(definition, { depth: null })}`);

        this.log.info(`Preparing (loading profiles, reading stdin, etc.) execution of "${definition.name}" command...`);
    }

    /**
     * Prepare for command execution. Actions such as reading stdin, auto-loading profiles, etc. will occur here before
     * the command handler is invoked.
     * @param {CommandResponse} response: The response object for command messaging.
     * @param {yargs.Arguments} commandArguments: The arguments specified on the command line.
     * @param invocation Command state local to this invocation.
     * @return {Promise<ICommandArguments>}: Promise to fulfill when complete.
     */
    private async prepare(response: CommandResponse, commandArguments: Arguments,
        invocation: IInvocation = { definition: this.definition }): Promise<ICommandArguments> {
        // Construct the imperative arguments - replacement/wrapper for Yargs to insulate handlers against any
        // changes made to Yargs
        let args: ICommandArguments = CliUtils.buildBaseArgs(commandArguments);
        const { definition } = invocation;
        const allOpts = (definition.options ?? []).concat(definition.positionals ?? []);
        const envArgs = CliUtils.extractEnvForOptions(this.envVariablePrefix, allOpts);
        const config = this.mConfig;
        if (definition.profile?.backend) {
            const loaded = ImperativeConfig.instance.loadedConfig;
            // Plug-in types need not have a typed option in the command's help.
            const selectors = ["profile", ...(loaded?.backends ?? []).map(entry => `${entry.profileType}-profile`)];
            for (const option of selectors) {
                if (allOpts.some(opt => opt.name === option)) continue;
                const value = CliUtils.getEnvValForOption(this.envVariablePrefix, option);
                if (value != null) envArgs[option] = value;
            }
            let resolved: ReturnType<typeof BackendResolver.resolve>;
            try {
                resolved = BackendResolver.resolve(definition, args, envArgs, config, loaded?.backends);
            } catch (err) {
                // The profile is unknown, so mask every secure property when logging the failed command
                Censor.setCensoredOptions({ profiles: loaded?.profiles, config });
                Censor.setCommandArguments(args);
                if (invocation.params) this.logInvocation(invocation.params, definition);
                throw err;
            }
            invocation.definition = { ...definition, profile: resolved.profile };
            invocation.backend = resolved.backend;
            args = resolved.args;
            Censor.setCensoredOptions({
                profiles: loaded?.profiles,
                config,
                commandDefinition: invocation.definition,
                commandArguments: args,
                additionalProfileTypes: [...definition.profile.required ?? [], ...definition.profile.optional ?? []]
            });
            Censor.setCommandArguments(args);
            if (invocation.params) this.logInvocation(invocation.params, invocation.definition);
        } else {
            this.log.trace(`Base set of arguments from Yargs parse:\n${this.censoredInspect(args)}`);
            this.log.trace(`Set of options and positionals defined on the command:\n${inspect(allOpts)}`);
            this.log.trace(`Arguments extracted from :\n${this.censoredInspect(args)}`);
            args = CliUtils.mergeArguments(envArgs, args);
        }
        this.log.trace(`Arguments merged :\n${this.censoredInspect(args)}`);

        // Extract arguments from stdin
        this.log.trace(`Reading stdin for "${this.definition.name}" command...`);
        await SharedOptions.readStdinIfRequested(commandArguments, response, this.definition.type);

        // Build an object that contains all the options loaded from config
        if (config != null) {
            // Merge the arguments from the config into the CLI args
            const profArgs = CliUtils.getOptValuesFromConfig(config, invocation.definition.profile, args, allOpts);
            this.log.trace(`Arguments extracted from the config:\n${this.censoredInspect(profArgs)}`);
            args = CliUtils.mergeArguments(profArgs, args);
        }

        // Set the default value for all options if defaultValue was specified on the command
        // definition and the option was not specified
        for (const option of allOpts) {
            if (invocation.backend && option.defaultForBackend != null && option.defaultForBackend !== invocation.backend.profileType) {
                continue;
            }
            if (option.defaultValue != null && args[option.name] == null && !args[Constants.DISABLE_DEFAULTS_OPTION]) {
                const defaultedArgs = CliUtils.setOptionValue(option.name,
                    "aliases" in option ? option.aliases : [],
                    option.defaultValue
                );
                args = CliUtils.mergeArguments(args, defaultedArgs);
            }
        }

        // Ensure that throughout this process we didn't nuke "_" or "$0"
        args.$0 = commandArguments.$0;
        args._ = commandArguments._;

        // Log for debugging
        this.log.trace(`Full argument object constructed:\n${this.censoredInspect(args)}`);
        return args;
    }

    /**
     * Internal accessor for the logger instance.
     * @readonly
     * @private
     * @type {Logger}
     * @memberof CommandProcessor
     */
    private get log(): Logger {
        return this.mLogger;
    }

    /**
     * Render an object for a trace log message with every secure value censored. Arguments, config-derived
     * values and responses carry credentials (including those loaded from the secure vault), so they must never
     * be inspected raw. A failure to censor must not fail the command, so it is replaced by the censor mask.
     * @private
     * @param {object} data - The object to render
     * @param {InspectOptions} options - Options passed to util.inspect
     * @returns {string} The censored, inspected representation of the object
     * @memberof CommandProcessor
     */
    private censoredInspect(data: object, options?: InspectOptions): string {
        try {
            return inspect(Censor.censorObject(data), options);
        } catch (censorError) {
            return Censor.CENSOR_RESPONSE;
        }
    }

    /**
     * Build the response object for the command based on the invoke parameters. The command response object is
     * passed to the handlers to allow them to perform console messages, response JSON construction, progress bars, etc.
     * @private
     * @param {IInvokeCommandParms} params
     * @param definition Effective command definition.
     * @returns {CommandResponse}
     * @memberof CommandProcessor
     */
    private constructResponseObject(params: IInvokeCommandParms, definition = this.definition): CommandResponse {
        this.log.trace(`Constructing response object for "${this.definition.name}" command...`);
        return new CommandResponse({
            definition,
            args: params.arguments,
            silent: params.silent == null ? false : params.silent,
            responseFormat: params.responseFormat,
            stream: this.mDaemonContext?.stream ?? ImperativeConfig.instance.daemonContext?.stream
        });
    }

    /** Ask the command's client whether it trusts the directory. */
    private static async promptForConfigTrust(response: CommandResponse, dir: string): Promise<boolean> {
        try {
            const answer = await response.console.prompt(
                `Trust project configuration in '${dir}' for current and future use ` +
                "across Zowe components? [y/N] "
            );
            const reply = answer?.trim().toLowerCase();
            return reply === "y" || reply === "yes";
        } catch (err) {
            Logger.getImperativeLogger().warn(`Unable to prompt for trust of '${dir}'; project configuration will be ignored: ${err.message}`);
            return false;
        }
    }

    /**
     * Get stdin stream for the command handler to use. In daemon mode this is
     * a stream of data received from the daemon client. Otherwise it defaults
     * to `process.stdin`.
     * @returns Readable stream containing stdin data
     */
    private getStdinStream(): stream.Readable {
        return this.mDaemonContext?.stdinStream || process.stdin;
    }

    /**
     * Attempt to load a handler
     * @param {CommandResponse} response - command response to use to log errors in case of failure
     * @param {string} handlerPath - the specified path to the handler, we will attempt to load this
     * @returns {ICommandHandler}
     */
    private attemptHandlerLoad(response: CommandResponse, handlerPath: string): ICommandHandler {
        try {
            this.log.info(`Requiring handler "${handlerPath}" for command "${handlerPath}"...`);
            const commandHandler: ICommandHandlerRequire = require(handlerPath);
            const handler = new commandHandler.default();
            this.log.info(`Handler "${handlerPath}" for command "${this.definition.name}" successfully loaded/required.`);
            return handler;
        } catch (handlerErr) {
            this.log.error(`Failed to load/require handler "${handlerPath}" for command "${this.definition.name}".`);
            this.log.error(`Error details: ${handlerErr.message}`);
            this.log.error("Diagnostic information:\n" +
                "Platform: '%s', Architecture: '%s', Process.argv: '%s'\n" +
                "Environmental variables: '%s'",
            os.platform(), os.arch(), Censor.censorCLIArgs(process.argv).join(" "),
            Censor.censorEnvVariables());
            const errorMessage: string = TextUtils.formatMessage(couldNotInstantiateCommandHandler.message, {
                commandHandler: nodePath.normalize(handlerPath) || "\"undefined or not specified\"",
                definitionName: this.definition.name
            });
            response.failed();
            response.console.errorHeader("Handler Instantiation Failed");
            response.console.error(errorMessage);
            response.data.setMessage(errorMessage);
            response.console.errorHeader("Error Details");
            response.console.error(handlerErr.message);
            response.setError({
                msg: errorMessage,
                additionalDetails: handlerErr.message
            });
            return undefined;
        }
    }

    /**
     * Finish the response by building the response object and optionally outputting the JSON response depending on the
     * modes selected.
     * @private
     * @param {CommandResponse} response
     * @returns {ICommandResponse}
     * @memberof CommandProcessor
     */
    private finishResponse(response: CommandResponse): ICommandResponse {
        const json: ICommandResponse = response.buildJsonResponse();
        if (!response.silent) {
            switch (response.responseFormat) {
                case "json":
                    response.writeJsonResponse();
                    break;
                case "default":
                // Do nothing - already written along the way
                    break;
                default:
                    throw new ImperativeError({
                        msg: `${CommandProcessor.ERROR_TAG} ` +
                            `The response format specified ("${response.responseFormat}") is not valid.`
                    });
            }
        }
        this.log.info(`Command "${this.definition.name}" completed with success flag: "${json.success}"`);
        this.log.trace(`Command "${this.definition.name}" finished. Response object:\n${this.censoredInspect(json, { depth: null })}`);
        response.endStream();
        return json;
    }

    /**
     * Respond to an error encountered when invoking a command handler
     * @param {Error | string} handlerErr - the error that was encountered
     * @param {CommandResponse} response - a response object to print error messages to
     * @param {string}  handlerPath - path to the handler with which an error was encountered
     */
    private handleHandlerError(handlerErr: Error | string, response: CommandResponse, handlerPath: string): void {
        // Mark the command as failed
        this.log.error(`Handler for command "${this.definition.name}" failed.`);

        response.failed();
        response.endProgressBar();
        response.progress.endSpinner?.();

        this.log.error("Diagnostic information:\n" +
            "Platform: '%s', Architecture: '%s', Process.argv: '%s'\n" +
            "Node versions: '%s'" +
            "Environmental variables: '%s'",
        os.platform(), os.arch(), Censor.censorCLIArgs(process.argv).join(" "),
        JSON.stringify(process.versions, null, 2),
        Censor.censorEnvVariables());

        // If this is an instance of an imperative error, then we are good to go and can formulate the response.
        // If it is an Error object, then something truly unexpected occurred in the handler.
        // If there is no error response (or something else), then the command was rejected with the reject method.
        if (handlerErr instanceof ImperativeError) {
            this.log.error(`Handler for ${this.mDefinition.name} rejected by thrown ImperativeError.`);
            response.setError(handlerErr.details);

            // display primary user message
            response.console.error(TextUtils.chalk.red(
                "Unable to perform this operation due to the following problem:"
            ));
            // Remove http status in 'message', since the same information was placed in additionalDetails.
            response.console.error(TextUtils.chalk.red(
                TextUtils.stripControlCharacters(handlerErr.message.replace(/Rest API failure with HTTP\(S\) status \d\d\d\n/, ""))
            ));

            // display server response
            const responseTitle = "Response From Service";
            if (handlerErr.causeErrors) {
                try {
                    const causeErrorsJson = JSON.parse(handlerErr.causeErrors);
                    response.console.error("\n" + TextUtils.chalk.bold.yellow(responseTitle));
                    response.console.error(TextUtils.stripControlCharacters(TextUtils.prettyJson(causeErrorsJson, undefined, false, "")));
                } catch (parseErr) {
                    // causeErrors was not JSON.
                    const causeErrString: string = TextUtils.stripControlCharacters(handlerErr.causeErrors.toString());
                    if (causeErrString.length > 0) {
                        // output the text value of causeErrors
                        response.console.error("\n" + TextUtils.chalk.bold.yellow(responseTitle));
                        response.console.error(causeErrString);
                    }
                }
            }

            // display diagnostic information
            const diagInfo: string = (handlerErr as ImperativeError).details.additionalDetails;
            if (diagInfo?.length > 0) {
                response.console.error(TextUtils.chalk.bold.yellow("\nDiagnostic Information"));
                response.console.error(TextUtils.stripControlCharacters(diagInfo));
            }

            response.data.setMessage(handlerErr.message);

        } else if (handlerErr instanceof Error) {
            this.log.error(`Handler for ${this.mDefinition.name} rejected by unhandled exception.`);
            response.setError({ msg: handlerErr.message, stack: handlerErr.stack });
            response.data.setMessage(unexpectedCommandError.message + ": " + handlerErr.message);
            this.log.error(`An error was thrown during command execution of "${this.definition.name}". Error Details: ${handlerErr.message}`);
            response.console.errorHeader(unexpectedCommandError.message);
            response.console.error(`Please review the message and stack below.\n` +
                `Contact the creator of handler:\n` +
                `"${handlerPath}"`);

            // Print the message if present
            response.console.errorHeader("Message");
            if (handlerErr.message) {
                response.console.error(TextUtils.stripControlCharacters(handlerErr.message));
            } else {
                response.console.error("No message present in the error.");
            }

            // Print the stack if present
            response.console.errorHeader("Stack");
            if (handlerErr.stack) {
                response.console.error(TextUtils.stripControlCharacters(handlerErr.stack));
                this.log.error("Error stack: " + handlerErr.stack);
            } else {
                response.console.error("No error stack present in the error.");
            }
        } else if (typeof handlerErr === "string") {
            this.log.error(`The handler rejected (or threw an error) and the response was of type string: ${handlerErr}`);
            response.console.errorHeader("Command Error");
            response.console.error(TextUtils.stripControlCharacters(handlerErr));
            response.data.setMessage(handlerErr);
            response.setError({ msg: handlerErr });
        } else if (handlerErr == null) {
            this.log.error("The handler rejected the promise with no message or error.");
            response.data.setMessage("Command failed");
            response.setError({ msg: "Command Failed" });
        } else {
            this.log.error("The handler rejected the promise via some means other than " +
                "throwing an Error/ImperativeError or rejecting the promise with a string/nothing.");
            response.console.errorHeader(unexpectedCommandError.message);
            response.console.error("The command indicated failure through an unexpected means.");
            response.console.error(`Contact the creator of handler:`);
            response.console.error(`"${handlerPath}"`);
            response.data.setObj(handlerErr);
        }
    }
}
