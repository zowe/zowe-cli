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

import { ICommandHandler, IHandlerParameters } from "../../../../../cmd";
import { ImperativeConfig, ProcessUtils, TextUtils } from "../../../../../utilities";
import { Config, ConfigConstants, ConfigSchema, IConfig } from "../../../../../config";
import { IProfileProperty } from "../../../../../profiles";
import { ConfigBuilder } from "../../../../../config/src/ConfigBuilder";
import { IConfigBuilderOpts } from "../../../../../config/src/doc/IConfigBuilderOpts";
import { ConfigUtils } from "../../../../../config/src/ConfigUtils";
import { OverridesLoader } from "../../../OverridesLoader";
import * as JSONC from "comment-json";
import * as lodash from "lodash";
import { diff } from "jest-diff";
import stripAnsi = require("strip-ansi");

/**
 * Init config
 */
export default class InitHandler implements ICommandHandler {
    private params: IHandlerParameters;

    /**
     * List of property names that have been prompted for.
     */
    private promptProps: string[];

    /**
     * Process the command and input.
     *
     * @param {IHandlerParameters} params Parameters supplied by yargs
     *
     * @throws {ImperativeError}
     */
    public async process(params: IHandlerParameters): Promise<void> {
        ConfigUtils.assertConfigEditAllowed("init");
        this.params = params;
        this.promptProps = [];

        // Load the config and set the active layer according to user options
        await OverridesLoader.ensureCredentialManagerLoaded();
        const config = ImperativeConfig.instance.config;
        const globalConfig: boolean = params.arguments?.globalConfig ? true : false;
        const configDir = globalConfig ? null : process.cwd();
        config.api.layers.activate(params.arguments.userConfig, globalConfig, configDir);
        const layer = config.api.layers.get();

        // Do a dry run if dryRun flag is present. Otherwise, initialize or overwrite the config
        if (params.arguments.dryRun && params.arguments.dryRun === true) {
            let dryRun = await this.initForDryRun(config, params.arguments.userConfig, globalConfig);

            // Merge and display, do not save
            // Handle if the file doesn't actually exist
            let original: any = layer;
            let originalProperties: any;

            if (original.exists === false) {
                originalProperties = {};
            } else {
                // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
                originalProperties = JSONC.parse(JSONC.stringify(original.properties, null, ConfigConstants.INDENT)) as any;

                // Hide secure stuff
                for (const secureProp of ImperativeConfig.instance.config.api.secure.secureFields(original)) {
                    if (lodash.has(originalProperties, secureProp)) {
                        lodash.unset(originalProperties, secureProp);
                    }
                }
            }
            // Typecasting because of this issue: https://github.com/kaelzhang/node-comment-json/issues/42
            const dryRunProperties = JSONC.parse(JSONC.stringify(dryRun.properties, null, ConfigConstants.INDENT)) as any;

            // Hide secure stuff
            for (const secureProp of ImperativeConfig.instance.config.api.secure.findSecure(dryRun.properties.profiles, "profiles")) {
                if (lodash.has(dryRunProperties, secureProp)) {
                    lodash.unset(dryRunProperties, secureProp);
                }
            }

            original = JSONC.stringify(originalProperties, null, ConfigConstants.INDENT);
            dryRun = JSONC.stringify(dryRunProperties, null, ConfigConstants.INDENT);

            let jsonDiff = diff(original, dryRun, {
                aAnnotation: "Removed",
                bAnnotation: "Added",
                aColor: TextUtils.chalk.red,
                bColor: TextUtils.chalk.green
            });

            if (stripAnsi(jsonDiff) === "Compared values have no visual difference.") {
                jsonDiff = dryRun;
            }

            params.response.console.log(jsonDiff);
            params.response.data.setObj(jsonDiff);
        } else {
            await this.initWithSchema(config, params.arguments.userConfig, globalConfig, params.arguments.overwrite && params.arguments.forSure);

            if (params.arguments.prompt !== false && config.api.secure.loadFailed && config.api.secure.secureFields().length > 0) {
                const warning = ConfigUtils.secureSaveError();
                let message = "Warning:\n" + warning.message + " Skipped prompting for credentials.";

                if (warning.additionalDetails) {
                    message += `\n\n${warning.additionalDetails}\n`;
                }

                params.response.console.log(TextUtils.chalk.yellow(message));
            }

            // Write the active created/updated config layer
            await config.save();
            params.response.console.log(`Saved config template to ${layer.path}`);

            if (params.arguments.edit && params.arguments.edit === true) {
                ProcessUtils.openInEditor(layer.path, params.arguments.editor);
            }
        }
    }

    /**
     * Creates JSON template for config. Also creates a schema file in the same
     * folder alongside the config.
     * @param config Config object to be populated
     * @param user If true, properties will be left empty for user config
     * @param globalConfig Is the config to be a global config?
     * @param overwrite Shall we overwrite an existing config?
     */
    private async initWithSchema(config: Config, user: boolean, globalConfig: boolean, overwrite: boolean): Promise<void> {
        const opts: IConfigBuilderOpts = {};
        if (!user) {
            opts.populateProperties = true;
            opts.getValueBack = this.promptForProp.bind(this);
        }

        // Build new config and merge with existing layer or overwrite it if overwrite & forSure options are present
        const newConfig: IConfig = await ConfigBuilder.build(ImperativeConfig.instance.loadedConfig, globalConfig, opts);
        if (overwrite) {
            config.api.layers.set(newConfig);
        } else {
            const oldConfig = config.layerActive().properties;
            const baseProfileNm: string = ConfigUtils.formGlobOrProjProfileNm("base", globalConfig);
            if (oldConfig.profiles[baseProfileNm]?.properties != null) {
                // Remove values that should be overwritten from old base profile
                for (const propName of Object.keys(oldConfig.profiles[baseProfileNm].properties)) {
                    const newPropValue = newConfig.profiles[baseProfileNm].properties[propName];
                    if (this.promptProps.includes(propName) && newPropValue != null && newPropValue !== "") {
                        delete oldConfig.profiles[baseProfileNm].properties[propName];
                    }
                }
            }
            config.api.layers.merge(newConfig);
        }

        // Build the schema and write it to disk
        ConfigSchema.updateSchema();
    }

    /**
     * Do a dry run of creating JSON template for config.
     * Also create a schema file in the same folder alongside the config.
     * @param config Config object to be populated
     * @param user If true, properties will be left empty for user config
     * @param globalConfig Is the config to be a global config?
     */
    private async initForDryRun(config: Config, user: boolean, globalConfig: boolean): Promise<any> {
        const opts: IConfigBuilderOpts = {};
        if (!user) {
            opts.populateProperties = true;
        }

        // Build new config and merge with existing layer
        const newConfig: IConfig = await ConfigBuilder.build(ImperativeConfig.instance.loadedConfig, globalConfig, opts);
        return config.api.layers.merge(newConfig, true);
    }

    /**
     * Prompts for the value of a property on the CLI. Returns null if `--prompt false`
     * argument is passed, or prompt times out, or a blank value is entered.
     * @param propName The name of the property
     * @param property The profile property definition
     */
    private async promptForProp(propName: string, property: IProfileProperty): Promise<any> {
        // skip prompting in CI environment
        if (this.params.arguments.prompt === false || ImperativeConfig.instance.config.api.secure.loadFailed) {
            return null;
        }

        // get the summary and value
        let propDesc = propName;
        if ((property as any).optionDefinition?.description != null) {
            propDesc += ` (${(property as any).optionDefinition.description})`;
        }

        this.promptProps.push(propName);
        const propValue: any = await this.params.response.console.prompt(
            `Enter ${propDesc} ${ConfigConstants.SKIP_PROMPT}`, { hideText: property.secure });
        // coerce to correct type
        if (propValue && propValue.trim().length > 0) {
            // TODO How to handle profile property with multiple types
            // Same TODO as `private ConfigBuilder.getDefaultValue()`
            const propType = Array.isArray(property.type)? property.type[0] : property.type;
            return ConfigUtils.coercePropValue(propValue, propType);
        }

        return propValue || null;
    }
}
