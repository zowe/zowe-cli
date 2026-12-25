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

import {
    ICommandArguments,
    ICommandOptionDefinition,
    Logger,
    ISession
} from "@zowe/imperative";

/**
 * Utility Methods for Zowe
 * @export
 */
export class ZosmfSession {

    public static ZOSMF_CONNECTION_OPTION_GROUP = "Zosmf Connection Options";

    /**
     * Option used in profile creation and commands for hostname for z/OSMF
     */
    public static ZOSMF_OPTION_HOST: ICommandOptionDefinition = {
        name: "host",
        aliases: ["H"],
        description: "The z/OSMF server host name.",
        type: "string",
        required: false,
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used in profile creation and commands for port for z/OSMF
     */
    public static ZOSMF_OPTION_PORT: ICommandOptionDefinition = {
        name: "port",
        aliases: ["P"],
        description: "The z/OSMF server port.",
        type: "number",
        defaultValue: 443,
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used in profile creation and commands for username / ID for z/OSMF
     */
    public static ZOSMF_OPTION_USER: ICommandOptionDefinition = {
        name: "user",
        aliases: ["u"],
        description: "Mainframe (z/OSMF) user name, which can be the same as your TSO login.",
        type: "string",
        required: false,
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used in profile creation and commands for password/passphrase for z/OSMF
     */
    public static ZOSMF_OPTION_PASSWORD: ICommandOptionDefinition = {
        name: "password",
        aliases: ["pass", "pw"],
        description: "Mainframe (z/OSMF) password, which can be the same as your TSO password.",
        type: "string",
        required: false,
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used in profile creation and commands for rejectUnauthorized setting for connecting to z/OSMF
     */
    public static ZOSMF_OPTION_REJECT_UNAUTHORIZED: ICommandOptionDefinition = {
        name: "reject-unauthorized",
        aliases: ["ru"],
        description: "Reject self-signed certificates.",
        type: "boolean",
        defaultValue: true,
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used in profile creation and commands for base path setting for connecting to z/OSMF
     */
    public static ZOSMF_OPTION_BASE_PATH: ICommandOptionDefinition = {
        name: "base-path",
        aliases: ["bp"],
        description: "The base path for your API mediation layer instance." +
            " Specify this option to prepend the base path to all z/OSMF resources when making REST requests." +
            " Do not specify this option if you are not using an API mediation layer.",
        type: "string",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used to specify HTTP or HTTPS Protocol
     */
    public static ZOSMF_OPTION_PROTOCOL: ICommandOptionDefinition = {
        name: "protocol",
        description: "The protocol used (HTTP or HTTPS)",
        type: "string",
        defaultValue: "https",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP,
        allowableValues: {values: ["http", "https"], caseSensitive: false}
    };

    /**
     * Option used to specify the path to the certificate file for authentication
     */
    public static ZOSMF_OPTION_CERT_FILE: ICommandOptionDefinition = {
        name: "cert-file",
        description: "The file path to a certificate file to use for authentication",
        type: "existingLocalFile",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used to specify the path to the cert's key file for authentication
     */
    public static ZOSMF_OPTION_CERT_KEY_FILE: ICommandOptionDefinition = {
        name: "cert-key-file",
        description: "The file path to a certificate key file to use for authentication",
        type: "existingLocalFile",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used to specify the account name for PKCS 12 certificate stored in credential manager
     */
    public static ZOSMF_OPTION_CERT_ACCOUNT: ICommandOptionDefinition = {
        name: "cert-account",
        description: "The account name for PKCS 12 certificate stored in credential manager",
        type: "string",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option used to specify the path to the certificate file for authentication
     */
    // public static ZOSMF_OPTION_CERT_FILE_PASSPHRASE: ICommandOptionDefinition = {
    //     name: "cert-file-passphrase",
    //     description: "The passphrase to decrypt a certificate file to use for authentication",
    //     type: "string",
    //     group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    // };

    /**
     * Option to specify a request completion timeout
     */
    public static ZOSMF_OPTION_COMPLETION_TIMEOUT: ICommandOptionDefinition = {
        name: "completion-timeout",
        aliases: ["cto"],
        description: "The amount in time, in seconds, a REST operation should wait to complete before timing out",
        type: "number",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Option to specify a request establishment timeout
     */
    public static ZOSMF_OPTION_ESTABLISH_CONNECTION_TIMEOUT: ICommandOptionDefinition = {
        name: "establish-connection-timeout",
        aliases: ["ecto"],
        description: "The amount of time, in seconds, a REST operation should wait while connecting to the server before timing out",
        type: "number",
        group: ZosmfSession.ZOSMF_CONNECTION_OPTION_GROUP
    };

    /**
     * Options related to connecting to z/OSMF
     * These options can be filled in if the user creates a profile
     */
    public static ZOSMF_CONNECTION_OPTIONS: ICommandOptionDefinition[] = [
        ZosmfSession.ZOSMF_OPTION_HOST,
        ZosmfSession.ZOSMF_OPTION_PORT,
        ZosmfSession.ZOSMF_OPTION_USER,
        ZosmfSession.ZOSMF_OPTION_PASSWORD,
        ZosmfSession.ZOSMF_OPTION_REJECT_UNAUTHORIZED,
        ZosmfSession.ZOSMF_OPTION_BASE_PATH,
        ZosmfSession.ZOSMF_OPTION_PROTOCOL,
        ZosmfSession.ZOSMF_OPTION_CERT_FILE,
        ZosmfSession.ZOSMF_OPTION_CERT_KEY_FILE,
        ZosmfSession.ZOSMF_OPTION_CERT_ACCOUNT,
        ZosmfSession.ZOSMF_OPTION_COMPLETION_TIMEOUT,
        ZosmfSession.ZOSMF_OPTION_ESTABLISH_CONNECTION_TIMEOUT,
        // ZosmfSession.ZOSMF_OPTION_CERT_FILE_PASSPHRASE
    ];

    /** Connection options for command groups that support backend selection. */
    public static readonly ZOSMF_BACKEND_CONNECTION_OPTIONS: ICommandOptionDefinition[] =
        ZosmfSession.ZOSMF_CONNECTION_OPTIONS.map(option =>
            option.defaultValue === undefined ? option : { ...option, defaultForBackend: "zosmf" }
        );

    /**
     * Given command line arguments, create an session configuration object.
     * @param {ICommandArguments} args - The arguments specified by the user
     * @returns {ISession} - A session configuration to be used for a session.
    */
    public static createSessCfgFromArgs(args: ICommandArguments): ISession {
        const msToSecs = 1000;
        return {
            rejectUnauthorized: args.rejectUnauthorized,
            basePath: args.basePath,
            protocol: args.protocol ? args.protocol.toLowerCase() : 'https',
            requestCompletionTimeout: isNaN(args.completionTimeout) ? undefined : args.completionTimeout * msToSecs,
            socketConnectTimeout: isNaN(args.establishConnectionTimeout) ? undefined : args.establishConnectionTimeout * msToSecs,
            certAccount: args.certAccount,
            allowedLoginMethod: args.allowedLoginMethod,
            authTypeOrder: args.authOrder
        };
    }

    private static get log(): Logger {
        return Logger.getAppLogger();
    }
}
