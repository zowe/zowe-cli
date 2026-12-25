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

import { ZosmfSession } from "../../src/ZosmfSession";
import { ApimlDecisionReason, ConnectionPropsForSessCfg, Session, ISession, ICommandArguments, SessConstants } from "@zowe/imperative";

describe("zosmf utils", () => {
    it("scopes connection defaults to z/OSMF on backend-aware commands", () => {
        const defaults = ZosmfSession.ZOSMF_BACKEND_CONNECTION_OPTIONS.filter(option => option.defaultValue !== undefined);
        expect(defaults.length).toBeGreaterThan(0);
        for (const option of defaults) {
            expect(option.defaultForBackend).toBe("zosmf");
        }
    });

    it("should create a session config from cmd args",  () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            host: "fake",
            port: "fake",
            rejectUnauthorized: false,
            basePath: "fakeBasePath",
            tokenValue: "fake",
            tokenType: "fake",
            completionTimeout: 60,
            establishConnectionTimeout: 30
        };
        const sessIntface: ISession = ZosmfSession.createSessCfgFromArgs(args);
        expect(sessIntface.basePath).toBe("fakeBasePath");
        expect(sessIntface.rejectUnauthorized).toBe(false);
        expect(sessIntface.protocol).toBe("https");
        expect(sessIntface.requestCompletionTimeout).toBe(60000);
        expect(sessIntface.socketConnectTimeout).toBe(30000);
    });

    it("should pass a direct allowedLoginMethod into the session, so that isUsingApiml is false even with a basePath", () => {
        const args: ICommandArguments = { $0: "zowe", _: [""], basePath: "fakeBasePath", allowedLoginMethod: "direct-basic" };
        const sessCfg: ISession = { hostname: "fakeHost", ...ZosmfSession.createSessCfgFromArgs(args) };
        const session = new Session(sessCfg);

        expect(session.ISession.allowedLoginMethod).toBe("direct-basic");
        expect(session.isUsingApiml()).toBe(false);
        expect(session.getApimlDecision().reason).toBe(ApimlDecisionReason.ALLOWED_LOGIN_METHOD_DIRECT);
    });

    it("should pass an apiml allowedLoginMethod into the session, so that isUsingApiml is true without a basePath", () => {
        const args: ICommandArguments = { $0: "zowe", _: [""], allowedLoginMethod: "apiml-basic" };
        const sessCfg: ISession = { hostname: "fakeHost", ...ZosmfSession.createSessCfgFromArgs(args) };
        const session = new Session(sessCfg);

        expect(session.ISession.allowedLoginMethod).toBe("apiml-basic");
        expect(session.isUsingApiml()).toBe(true);
        expect(session.getApimlDecision().reason).toBe(ApimlDecisionReason.ALLOWED_LOGIN_METHOD_APIML);
    });

    it("Should create a session object when tokenValue and tokenType are present", async () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            host: "fakeHost",
            port: "fakePort",
            rejectUnauthorized: false,
            basePath: "fakeBasePath",
            tokenValue: "fakeTokenValue",
            tokenType: "fakeTokenType"
        };
        const sessCfg = await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(
            ZosmfSession.createSessCfgFromArgs(args),
            args
        );
        const session: Session = new Session(sessCfg);

        expect(session.ISession.hostname).toBe("fakeHost");
        expect(session.ISession.port).toBe("fakePort");
        expect(session.ISession.rejectUnauthorized).toBe(false);
        expect(session.ISession.basePath).toBe("fakeBasePath");
        expect(session.ISession.tokenValue).toBe("fakeTokenValue");
        expect(session.ISession.tokenType).toBe("fakeTokenType");
        expect(session.ISession.protocol).toBe("https");
        expect(session.ISession.user).toBe(undefined);
        expect(session.ISession.password).toBe(undefined);
    });

    it("Should create a session object when certFile and certKeyFile are present", async () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            host: "fakeHost",
            port: "fakePort",
            rejectUnauthorized: false,
            basePath: "fakeBasePath",
            certFile: "/fake/cert/path",
            certKeyFile: "/fake/key/path"
        };
        const sessCfg = await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(
            ZosmfSession.createSessCfgFromArgs(args),
            args
        );
        const session: Session = new Session(sessCfg);

        expect(session.ISession.hostname).toBe("fakeHost");
        expect(session.ISession.port).toBe("fakePort");
        expect(session.ISession.rejectUnauthorized).toBe(false);
        expect(session.ISession.basePath).toBe("fakeBasePath");
        expect(session.ISession.cert).toBe("/fake/cert/path");
        expect(session.ISession.certKey).toBe("/fake/key/path");
        expect(session.ISession.protocol).toBe("https");
        expect(session.ISession.user).toBe(undefined);
        expect(session.ISession.password).toBe(undefined);
        expect(session.ISession.tokenValue).toBe(undefined);
        expect(session.ISession.tokenType).toBe(undefined);
    });

    it("should fail to create a session when username, password, and token are not present", async () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            host: "fakeHost",
            port: "fakePort",
            rejectUnauthorized: false,
            basePath: "fakeBasePath"
        };
        const sessCfg = await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(
            ZosmfSession.createSessCfgFromArgs(args),
            args, {doPrompting: false}
        );

        // ConnectionPropsForSessCfg now returns "none". To cover this scenario, set session type to basic.
        sessCfg.type = SessConstants.AUTH_TYPE_BASIC;

        let error;
        try {
            new Session(sessCfg);
        } catch (err) {
            error = err;
        }
        expect(error.toString()).toContain("Must have user & password OR base64 encoded credentials");
    });

    it("should fail to create a session when host is not present", async () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            port: "fakePort",
            user: "fakeUser",
            password: "fakePassword",
            rejectUnauthorized: false,
            basePath: "fakeBasePath"
        };
        const sessCfg = await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(
            ZosmfSession.createSessCfgFromArgs(args),
            args, {doPrompting: false}
        );

        let error;
        try {
            new Session(sessCfg);
        } catch (err) {
            error = err;
        }
        expect(error.toString()).toContain("Required parameter 'hostname' must be defined");
    });

    it("should fail to create a session when tokenValue and tokenType are undefined", async () => {
        const args: ICommandArguments = {
            $0: "zowe",
            _: [""],
            host: "fakeHost",
            port: "fakePort",
            rejectUnauthorized: false,
            basePath: undefined,
            tokenValue: undefined,
            tokenType: undefined
        };
        const sessCfg = await ConnectionPropsForSessCfg.addPropsOrPrompt<ISession>(
            ZosmfSession.createSessCfgFromArgs(args),
            args, {doPrompting: false}
        );

        // ConnectionPropsForSessCfg now returns "none". To cover this scenario, set session type to basic.
        sessCfg.type = SessConstants.AUTH_TYPE_BASIC;

        let error;
        try {
            new Session(sessCfg);
        } catch (err) {
            error = err;
        }
        expect(error.toString()).toContain("Must have user & password OR base64 encoded credentials");
    });
});
