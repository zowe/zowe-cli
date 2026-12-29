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

import { Logger, ImperativeError } from "@zowe/imperative";
import { ClientChannel, Client } from "ssh2";
import { createHash } from "crypto";
import { SshSession } from "./SshSession";
import { SshKnownHosts } from "./SshKnownHosts";
import { ZosUssMessages } from "./constants/ZosUss.messages";

/**
 * Tracks state about a single connection attempt that needs to be shared between the host key
 * verifier (which runs during the handshake) and the connection error handler.
 */
interface IConnectionState {
    /** Set to true when the connection was aborted because the server's host key was not trusted. */
    hostKeyRejected: boolean;
    /** Set to true when the rejected host key differed from a profile or known_hosts key. */
    hostKeyChanged: boolean;
    /** Details for revoked keys or a known_hosts file that could not be read. */
    hostKeyError?: string;
}

export class Shell {
    public static readonly startCmdFlag = "@@START OF COMMAND@@";

    public static readonly connRefusedFlag = "ECONNREFUSED";

    public static readonly expiredPasswordFlag = "FOTS1668";

    public static executeSsh(session: SshSession,
        command: string,
        stdoutHandler: (data: string) => void,
        removeExtraCharactersFromOutput = false,
        useExecMode = false): Promise<any> {
        // If exec mode is requested, delegate to executeExec
        if (useExecMode) {
            return this.executeExec(session, command, stdoutHandler);
        }
        let hasAuthFailed = false;
        const connState: IConnectionState = { hostKeyRejected: false, hostKeyChanged: false };
        const promise = new Promise<any>((resolve, reject) => {
            const conn = new Client();
            conn.on("ready", () => {
                conn.shell((err: any, stream: ClientChannel) => {
                    if (err) {
                        conn.end();
                        reject(new ImperativeError({
                            msg: ZosUssMessages.unexpected.message + ":\n" + err.message
                        }));
                        return;
                    }
                    let dataBuffer = "";
                    let dataToPrint = "";
                    let isUserCommand = false;
                    let rc: number;

                    // isolate the command
                    // eslint-disable-next-line @typescript-eslint/no-magic-numbers
                    const cmd = command.slice(0, 75);

                    stream.on("exit", (exitcode: number) => {
                        Logger.getAppLogger().debug(`Return Code: ${exitcode}`);
                        if (dataBuffer.trim().length > 1) {
                            // normally the last line is "\r\n$ " and we don't care about it
                            // but we need to handle the case of an incomplete line at the end
                            // which can happen when commands terminate abruptly
                            stdoutHandler(dataBuffer.slice(0, dataBuffer.lastIndexOf("$")));
                        }
                        rc = exitcode;
                    });
                    stream.on("close", () => {
                        Logger.getAppLogger().debug("SSH connection closed");
                        if (!hasAuthFailed) stdoutHandler("\n");
                        conn.end();
                        resolve(rc);
                    });
                    stream.on("data", (data: Buffer | string) => {
                        Logger.getAppLogger().debug("\n[Received data begin]" + data + "[Received data end]\n");
                        // We do not know if password is expired until now.
                        // If it is, emit an error and shut down the stream.
                        if (dataBuffer.length === 0 && data.indexOf(this.expiredPasswordFlag) === 0) {
                            hasAuthFailed = true;
                            conn.emit("error", new Error(data.toString()));
                            stream.removeAllListeners("data");
                            stream.close();
                            return;
                        }
                        dataBuffer += data;

                        if (dataBuffer.includes("\r")) {
                            // when data is not received with complete lines,
                            // slice the last incomplete line and put it back to dataBuffer until it gets the complete line,
                            // rather than print it out right away
                            dataToPrint = dataBuffer.slice(0, dataBuffer.lastIndexOf("\r"));
                            dataBuffer = dataBuffer.slice(dataBuffer.lastIndexOf("\r"));

                            // check startCmdFlag: start printing out data
                            if (dataToPrint.match(new RegExp(`\n${this.startCmdFlag}`)) ||
                                dataToPrint.match(new RegExp("\\$ " + this.startCmdFlag))) {
                                dataToPrint = dataToPrint.slice(dataToPrint.indexOf(this.startCmdFlag) + this.startCmdFlag.length);
                                isUserCommand = true;
                            }

                            if (isUserCommand && dataToPrint.match(/\$ exit/)) {
                                // if exit found, print out stuff before exit, then stop printing out.
                                dataToPrint = dataToPrint.slice(0, dataToPrint.indexOf("$ exit"));
                                stdoutHandler(dataToPrint);
                                dataToPrint = "";
                                isUserCommand = false;
                            }
                            else if (isUserCommand && dataToPrint.length != 0) {
                                if (!dataToPrint.startsWith('\r\n$ '+cmd) && !dataToPrint.startsWith('\r<')){
                                    //only prints command output
                                    if (removeExtraCharactersFromOutput && dataToPrint.startsWith("\r\n$ "))
                                        dataToPrint = dataToPrint.replace(/\r\n\$\s/, "\r\n");
                                    stdoutHandler(dataToPrint);
                                    dataToPrint = "";
                                }
                            }
                        }
                    });

                    // exit multiple times in case of nested shells
                    stream.write(`export PS1='$ '\necho ${this.startCmdFlag}\n${command}\n` +
                    `exit $?\nexit $?\nexit $?\nexit $?\nexit $?\nexit $?\nexit $?\nexit $?\n`);
                    stream.end();
                });
            });
            conn.on("error", (err: Error) => {
                this.handleConnectionError(err, hasAuthFailed, reject, session, connState);
            });
            Shell.connect(conn, session, connState);
        });
        return promise;
    }

    /**
     * Execute a command using exec mode (no shell wrapping, faster)
     * @param session - SSH session
     * @param command - Command to execute
     * @param stdoutHandler - Handler for stdout data
     * @returns Promise with exit code
     */
    public static executeExec(session: SshSession,
        command: string,
        stdoutHandler: (data: string) => void): Promise<number> {
        let hasAuthFailed = false;
        const connState: IConnectionState = { hostKeyRejected: false, hostKeyChanged: false };
        const promise = new Promise<any>((resolve, reject) => {
            const conn = new Client();
            conn.on("ready", () => {
                conn.exec(command, (err: any, stream: ClientChannel) => {
                    if (err) {
                        reject(new ImperativeError({
                            msg: ZosUssMessages.unexpected.message + ":\n" + err.message
                        }));
                        return;
                    }
                    let rc: number;

                    stream.on("exit", (exitcode: number) => {
                        Logger.getAppLogger().debug(`Return Code: ${exitcode}`);
                        rc = exitcode;
                    });

                    stream.on("close", () => {
                        Logger.getAppLogger().debug("SSH connection closed");
                        if (!hasAuthFailed) stdoutHandler("\n");
                        conn.end();
                        resolve(rc);
                    });

                    stream.on("data", (data: Buffer | string) => {
                        Logger.getAppLogger().debug("\n[Received data begin]" + data + "[Received data end]\n");
                        // Check for expired password
                        if (data.toString().indexOf(this.expiredPasswordFlag) === 0) {
                            hasAuthFailed = true;
                            conn.emit("error", new Error(data.toString()));
                            stream.removeAllListeners("data");
                            stream.close();
                            return;
                        }
                        stdoutHandler(data.toString());
                    });

                    stream.stderr.on("data", (data: Buffer | string) => {
                        Logger.getAppLogger().debug("\n[Received stderr begin]" + data + "[Received stderr end]\n");
                        stdoutHandler(data.toString());
                    });
                });
            });
            conn.on("error", (err: Error) => {
                this.handleConnectionError(err, hasAuthFailed, reject, session, connState);
            });
            Shell.connect(conn, session, connState);
        });
        return promise;
    }

    /**
     * Execute a command in a specific directory using exec mode
     * @param session - SSH session
     * @param command - Command to execute
     * @param cwd - Working directory
     * @param stdoutHandler - Handler for stdout data
     * @returns Promise with exit code
     */
    public static async executeExecCwd(session: SshSession,
        command: string,
        cwd: string,
        stdoutHandler: (data: string) => void
    ): Promise<number> {
        // Escape cwd to prevent command injection
        const escapedCwd = `'${cwd.replaceAll("'", String.raw`'\''`)}'`;
        const cwdCommand = `cd ${escapedCwd} && ${command}`;
        return this.executeExec(session, cwdCommand, stdoutHandler);
    }

    /**
     * Handle SSH connection errors with appropriate error messages
     * @param err - The error object
     * @param hasAuthFailed - Flag indicating if authentication has failed
     * @param reject - Promise reject function
     * @param connState - Optional connection state carrying host key verification results
     */
    private static handleConnectionError(err: Error, hasAuthFailed: boolean, reject: (reason?: any) => void,
        session: SshSession, connState?: IConnectionState): void {
        if (connState?.hostKeyRejected) {
            reject(new ImperativeError({
                msg: connState.hostKeyError ?? (connState.hostKeyChanged ?
                    ZosUssMessages.hostKeyChanged.message :
                    ZosUssMessages.hostKeyVerificationFailed.message)
            }));
        } else if (err.message.startsWith(this.expiredPasswordFlag)) {
            reject(new ImperativeError({
                msg: ZosUssMessages.expiredPassword.message
            }));
        } else if (err.message.includes(ZosUssMessages.allAuthMethodsFailed.message)) {
            reject(new ImperativeError({
                msg: ZosUssMessages.allAuthMethodsFailed.message
            }));
        } else if (!hasAuthFailed && err.message.includes(ZosUssMessages.handshakeTimeout.message)) {
            reject(new ImperativeError({
                msg: ZosUssMessages.handshakeTimeout.message
            }));
        } else if (err.message.includes(this.connRefusedFlag)) {
            reject(new ImperativeError({
                msg: ZosUssMessages.connectionRefused.message + ":\n" + err.message
            }));
        } else {
            // The handshake can fail before the verifier runs (e.g. host key algorithm negotiation), so
            // hostKeyRejected is never set. Name the pinned key type here, as a rotated type surfaces this way.
            const pinnedType = this.getPinnedHostKeyType(session);
            reject(new ImperativeError({
                msg: pinnedType != null ?
                    `${ZosUssMessages.pinnedHostKeyConnectFailed.message} (pinned key type: ${pinnedType}).\n` + err.message :
                    ZosUssMessages.unexpected.message + ":\n" + err.message
            }));
        }
    }

    /**
     * Return the algorithm name of the pinned host key (e.g. "ssh-ed25519", "ssh-rsa"), or undefined when
     * verification is disabled, no key is pinned, or the pinned key cannot be parsed.
     * @param session - the SSH session being connected
     * @returns the pinned host key algorithm name, or undefined
     */
    public static getPinnedHostKeyType(session: SshSession): string | undefined {
        const pinnedKey = session.ISshSession.hostKey;
        if (session.ISshSession.insecure === true || pinnedKey == null ||
            pinnedKey === "" || pinnedKey === "undefined") {
            return undefined;
        }
        return this.getHostKeyAlgorithm(Buffer.from(pinnedKey, "base64"));
    }

    private static connect(connection: Client, session: SshSession, connState?: IConnectionState) {
        const authsAllowed = ["none"];

        // These are needed for authenticationHandler
        // The order is critical as this is the order of authentication that will be used.
        if (session.ISshSession.privateKey != null && session.ISshSession.privateKey !== "undefined") {
            authsAllowed.push("publickey");
        }
        if (session.ISshSession.password != null && session.ISshSession.password !== "undefined") {
            authsAllowed.push("password");
        }
        const pinnedAlgorithms = this.getPinnedHostKeyAlgorithms(session);
        let serverHostKey: string[] | { remove: RegExp; prepend: RegExp } = pinnedAlgorithms;
        const pinnedKey = session.ISshSession.hostKey;
        if (session.ISshSession.insecure !== true && (pinnedKey == null || pinnedKey === "" || pinnedKey === "undefined")) {
            let knownAlgorithms: string[];
            try {
                knownAlgorithms = SshKnownHosts.getHostKeyAlgorithms(session.ISshSession.hostname, session.ISshSession.port);
            } catch (err) {
                throw new ImperativeError({ msg: err.message });
            }
            if (knownAlgorithms.length > 0) {
                const names = knownAlgorithms.flatMap((algorithm) => algorithm === "ssh-rsa" ?
                    ["rsa-sha2-512", "rsa-sha2-256", "ssh-rsa"] : [algorithm]);
                const pattern = new RegExp(`^(?:${names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$`);
                // ssh2's prepend skips existing algorithms, so remove them first to move them ahead
                // of the defaults. A regex also lets ssh2 ignore unsupported known_hosts algorithms.
                serverHostKey = { remove: pattern, prepend: pattern };
            }
        }
        connection.connect({
            host: session.ISshSession.hostname,
            port: session.ISshSession.port,
            username: session.ISshSession.user,
            password: session.ISshSession.password,
            privateKey: session.ISshSession.privateKey != null && session.ISshSession.privateKey !== "undefined" ?
                require("fs").readFileSync(session.ISshSession.privateKey) : "",
            passphrase: session.ISshSession.keyPassphrase,
            authHandler: this.authenticationHandler(authsAllowed),
            hostVerifier: this.createHostVerifier(session, connState),
            // A profile pin restricts negotiation to that key type; known_hosts preferences retain
            // fallback algorithms. The presented key must still pass the host verifier below.
            ...serverHostKey != null ? { algorithms: { serverHostKey } } : {},
            readyTimeout: session.ISshSession.handshakeTimeout != null && session.ISshSession.handshakeTimeout !== undefined ?
                session.ISshSession.handshakeTimeout : 0,
            agent: session.ISshSession.identityAgent,
            agentForward: session.ISshSession.forwardAgent,
        } as any);
    }

    /**
     * Build the ssh2 host key verifier callback. Host key verification runs during the SSH handshake,
     * before any credentials are sent, so an untrusted server never receives the user's password.
     *
     * The presented key is trusted when:
     *  - host key verification is disabled (insecure === true), or
     *  - it matches the pinned {@link ISshSession.hostKey}, or
     *  - no key is pinned and it matches ~/.ssh/known_hosts.
     * Unless verification is disabled, a revoked key is rejected even when pinned. The known_hosts
     * file is never modified, and errors reading it reject the connection without invoking the hook.
     *
     * Otherwise (no pinned key, or the key changed) the decision is delegated to the session's
     * interactive {@link SshSession.hostKeyVerifier} hook if one is set (trust on first use); when no
     * hook is available (e.g. non-interactive SDK usage) the connection is rejected.
     *
     * @param session - the SSH session being connected
     * @returns an ssh2 hostVerifier callback
     */
    public static hostVerifier(session: SshSession): (key: Buffer, callback: (valid: boolean) => void) => void {
        return this.createHostVerifier(session);
    }

    public static createHostVerifier(session: SshSession, connState?: IConnectionState) {
        return (keyBuf: Buffer, callback: (valid: boolean) => void) => {
            // Verification explicitly disabled - accept any key (insecure).
            if (session.ISshSession.insecure === true) {
                callback(true);
                return;
            }

            const presentedKey = keyBuf.toString("base64");
            const pinnedKey = session.ISshSession.hostKey;
            const hasPinnedKey = pinnedKey != null && pinnedKey !== "" && pinnedKey !== "undefined";
            let knownHost: ReturnType<typeof SshKnownHosts.verify>;
            try {
                knownHost = SshKnownHosts.verify(session.ISshSession.hostname, keyBuf, session.ISshSession.port);
                if (knownHost.status === "revoked") {
                    throw new Error(ZosUssMessages.hostKeyRevoked.message);
                }
            } catch (err) {
                if (connState != null) {
                    connState.hostKeyRejected = true;
                    connState.hostKeyError = err.message;
                }
                callback(false);
                return;
            }

            // Pinned key matches the presented key - trusted, no prompt needed.
            if (hasPinnedKey && pinnedKey === presentedKey) {
                callback(true);
                return;
            }

            if (!hasPinnedKey && knownHost.status === "trusted") {
                callback(true);
                return;
            }

            const changed = hasPinnedKey || knownHost.status === "changed";

            // Key is unknown or has changed - delegate to the interactive hook if the caller provided one.
            if (session.hostKeyVerifier != null) {
                session.hostKeyVerifier({
                    fingerprint: this.getHostKeyFingerprint(keyBuf),
                    key: presentedKey,
                    changed,
                    pinnedFingerprint: hasPinnedKey ? this.getHostKeyFingerprint(Buffer.from(pinnedKey, "base64")) :
                        knownHost.knownFingerprint,
                    ...!hasPinnedKey && knownHost.status === "changed" ? { knownHosts: true } : {}
                }).then((trusted) => {
                    if (!trusted) {
                        if (connState != null) {
                            connState.hostKeyRejected = true;
                            connState.hostKeyChanged = changed;
                        }
                    }
                    callback(trusted === true);
                }).catch(() => {
                    if (connState != null) {
                        connState.hostKeyRejected = true;
                        connState.hostKeyChanged = changed;
                    }
                    callback(false);
                });
                return;
            }

            // No interactive layer available to trust the key - reject.
            if (connState != null) {
                connState.hostKeyRejected = true;
                connState.hostKeyChanged = changed;
            }
            callback(false);
        };
    }

    /**
     * Compute the OpenSSH-style SHA256 fingerprint of a host key for display to the user,
     * e.g. "SHA256:Xn5vB...". Matches the format shown by the standard `ssh` client.
     * @param keyBuf - the raw host key blob presented by the server
     * @returns the fingerprint string
     */
    public static getHostKeyFingerprint(keyBuf: Buffer): string {
        const digest = createHash("sha256").update(keyBuf).digest("base64").replace(/=+$/, "");
        return `SHA256:${digest}`;
    }

    /**
     * Extract the algorithm name from an SSH public key blob. The blob is self-describing: it begins with
     * a 4-byte big-endian length followed by the algorithm name, e.g. "ssh-ed25519" or "ssh-rsa".
     * @param keyBuf - the raw host key blob
     * @returns the algorithm name, or undefined if the blob cannot be parsed
     */
    public static getHostKeyAlgorithm(keyBuf: Buffer): string | undefined {
        // Need at least the 4-byte length prefix
        // eslint-disable-next-line @typescript-eslint/no-magic-numbers
        if (keyBuf == null || keyBuf.length < 4) {
            return undefined;
        }
        const nameLength = keyBuf.readUInt32BE(0);
        // eslint-disable-next-line @typescript-eslint/no-magic-numbers
        if (nameLength <= 0 || nameLength > keyBuf.length - 4) {
            return undefined;
        }
        // eslint-disable-next-line @typescript-eslint/no-magic-numbers
        const algorithm = keyBuf.subarray(4, 4 + nameLength).toString("ascii");
        // Guard against binary junk being interpreted as an algorithm name
        return /^[\w.@-]+$/.test(algorithm) ? algorithm : undefined;
    }

    /**
     * Determine which host key algorithm to request from the server, based on the pinned host key.
     * Returns undefined when verification is disabled, no key is pinned, or the pinned key cannot be
     * parsed - in which case ssh2's default algorithm negotiation applies.
     * @param session - the SSH session being connected
     * @returns the host key algorithm names to request, or undefined to use the default negotiation
     */
    public static getPinnedHostKeyAlgorithms(session: SshSession): string[] | undefined {
        const pinnedKey = session.ISshSession.hostKey;
        if (session.ISshSession.insecure === true || pinnedKey == null ||
            pinnedKey === "" || pinnedKey === "undefined") {
            return undefined;
        }
        const algorithm = this.getHostKeyAlgorithm(Buffer.from(pinnedKey, "base64"));
        if (algorithm == null) {
            return undefined;
        }
        // An RSA host key is stored as "ssh-rsa" but modern servers offer it under the SHA-2 names.
        // Request all three so the RSA key is still offered without the retired SHA-1 negotiation.
        if (algorithm === "ssh-rsa") {
            return ["rsa-sha2-512", "rsa-sha2-256", "ssh-rsa"];
        }
        return [algorithm];
    }

    public static async executeSshCwd(session: SshSession,
        command: string,
        cwd: string,
        stdoutHandler: (data: string) => void,
        removeExtraCharactersFromOutput = false,
        useExecMode = false
    ): Promise<any> {
        // If exec mode is requested, delegate to executeExecCwd
        if (useExecMode) {
            return this.executeExecCwd(session, command, cwd, stdoutHandler);
        }
        // Escape cwd to prevent command injection
        const escapedCwd = `'${cwd.replaceAll("'", String.raw`'\''`)}'`;
        const cwdCommand = `cd ${escapedCwd} && ${command}`;
        return this.executeSsh(session, cwdCommand, stdoutHandler, removeExtraCharactersFromOutput);
    }

    /**
     * Check whether a session can establish a working SSH connection. Resolves true on success, false for
     * non-host-key failures, and rejects with a host-key {@link ImperativeError} when the key is untrusted
     * or changed, so callers can tell that apart from bad credentials.
     * @param session - the SSH session to validate
     * @returns a promise resolving to true/false, or rejecting with a host-key error
     */
    public static async isConnectionValid(session: SshSession): Promise<boolean>{
        const connState: IConnectionState = { hostKeyRejected: false, hostKeyChanged: false };
        return new Promise((resolve, reject) => {
            const conn = new Client();
            conn.on("ready", () => conn.end() && resolve(true)).on("error", () => {
                if (connState.hostKeyRejected) {
                    reject(new ImperativeError({
                        msg: connState.hostKeyError ?? (connState.hostKeyChanged ?
                            ZosUssMessages.hostKeyChanged.message :
                            ZosUssMessages.hostKeyVerificationFailed.message)
                    }));
                    return;
                }
                resolve(false);
            });
            Shell.connect(conn, session, connState);
        });
    }

    private static authenticationHandler(authsAllowed: string[]) {
        let authPos = 0;
        return (_methodsLeft: string[], _partialSuccess: boolean, _callback: any) => {
            if (authPos === authsAllowed.length) {
                return false;
            }
            return authsAllowed[authPos++];
        };
    }
}
