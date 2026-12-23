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

jest.mock("@zowe/zos-jobs-for-zowe-sdk");
import { IHandlerParameters, ImperativeError, STRIP_CONTROL_CHARACTERS } from "@zowe/imperative";
import { GetJobs } from "@zowe/zos-jobs-for-zowe-sdk";
import { GetJobsData } from "../../../__resources__/GetJobsData";
import { SpoolFilesByJobidDefinition } from "../../../../../src/zosjobs/list/spool-files-by-jobid/SpoolFilesByJobid.definition";
import * as SpoolFileByIdHandler from "../../../../../src/zosjobs/view/spool-file-by-id/SpoolFileById.handler";
import * as fs from "fs";
import { UNIT_TEST_ZOSMF_PROF_OPTS } from "../../../../../../../__tests__/__src__/TestConstants";
import { mockHandlerParameters } from "@zowe/cli-test-utils";
import { cloneDeep } from "lodash";

// Disable coloring for the snapshots
process.env.FORCE_COLOR = "0";
const TEST_RESOURCES_DIR = __dirname + "/../../../__resources__";

const DEFAULT_PARAMETERS: IHandlerParameters = mockHandlerParameters({
    arguments: UNIT_TEST_ZOSMF_PROF_OPTS,
    positionals: ["zos-jobs", "view", "spool-file-by-id"],
    definition: SpoolFilesByJobidDefinition
});

describe("zos-jobs view spool-file-by-id handler", () => {

    afterEach(() => {
        jest.resetAllMocks();
    });

    it("should be able to get the content of a spool file", async () => {
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolContentById = jest.fn(async (_session, _jobname, _jobid, _spoolId) => {
            return fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt").toString();
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        params.arguments.spoolfileid = "2";
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledWith(jobSession, GetJobsData.SAMPLE_COMPLETE_JOB.jobname,
            GetJobsData.SAMPLE_COMPLETE_JOB.jobid, "2", undefined, { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
    });

    it("should pass --max-response-bytes as both the buffered and decompressed response limits", async () => {
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolContentById = jest.fn(async (_session, _jobname, _jobid, _spoolId) => {
            return fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt").toString();
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        params.arguments.spoolfileid = "2";
        params.arguments.maxResponseBytes = 1000000000;
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledWith(jobSession, GetJobsData.SAMPLE_COMPLETE_JOB.jobname,
            GetJobsData.SAMPLE_COMPLETE_JOB.jobid, "2", undefined,
            { maxBufferedResponseBytes: 1000000000, maxDecompressedResponseBytes: 1000000000 });
    });

    it("should be able to get the content of a spool file with encoding", async () => {
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolContentById = jest.fn(async (_session, _jobname, _jobid, _spoolId) => {
            return fs.readFileSync(TEST_RESOURCES_DIR + "/spool/example_spool_content.txt").toString();
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        params.arguments.spoolfileid = "2";
        params.arguments.encoding = "IBM-037";
        await handler.process(params);
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledWith(jobSession, GetJobsData.SAMPLE_COMPLETE_JOB.jobname,
            GetJobsData.SAMPLE_COMPLETE_JOB.jobid, "2", "IBM-037", { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
    });

    it("should flag spool content for control character removal", async () => {
        const spoolContent = "LINE\u001b]0;title\u0007 ONE\r\n\tLINE\u0000 TWO\u001b[1A\u001b[2K\n";
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolContentById = jest.fn(async (_session, _jobname, _jobid, _spoolId) => {
            return spoolContent;
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        params.arguments.spoolfileid = "2";
        params.response.console.log = jest.fn();
        params.response.data.setObj = jest.fn();
        params.response.data.setMessage = jest.fn();
        await handler.process(params);
        expect(params.response.console.log).toHaveBeenCalledTimes(1);
        const logArgs = (params.response.console.log as jest.Mock).mock.calls[0];
        expect(logArgs[0].toString()).toBe(spoolContent);
        expect(logArgs[1]).toBe(STRIP_CONTROL_CHARACTERS);
        // The JSON response keeps the content as received
        expect(params.response.data.setObj).toHaveBeenCalledWith(spoolContent);
    });

    it("should not transform an error thrown from get jobs getJob API", async () => {
        const failMessage = "You fail";
        let error;
        GetJobs.getJob = jest.fn((_session, _jobid) => {
            throw new ImperativeError({ msg: failMessage});
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        try {
            await handler.process(params);
        } catch (thrownError) {
            error = thrownError;
        }
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });

    it("should not transform an error thrown from get jobs getSpoolFilesForJob API", async () => {
        const failMessage = "You fail";
        let error;
        GetJobs.getJob = jest.fn(async (_session, _jobid) => {
            return GetJobsData.SAMPLE_COMPLETE_JOB;
        });
        GetJobs.getSpoolContentById = jest.fn((_session, _jobname, _jobid, _spoolId) => {
            throw new ImperativeError({ msg: failMessage});
        });
        const handler = new SpoolFileByIdHandler.default();
        const params = cloneDeep(DEFAULT_PARAMETERS);
        params.arguments.jobid = "j12345";
        params.arguments.spoolfileid = "2";
        try {
            await handler.process(params);
        } catch (thrownError) {
            error = thrownError;
        }
        const jobSession = handler["mSession"];
        expect(GetJobs.getJob).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledTimes(1);
        expect(GetJobs.getSpoolContentById).toHaveBeenCalledWith(jobSession, GetJobsData.SAMPLE_COMPLETE_JOB.jobname,
            GetJobsData.SAMPLE_COMPLETE_JOB.jobid, "2", undefined, { maxBufferedResponseBytes: undefined, maxDecompressedResponseBytes: undefined });
        expect(error).toBeDefined();
        expect(error instanceof ImperativeError).toBe(true);
        expect(error.message).toMatchSnapshot();
    });
});
