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
    AbstractSession, EncodeUri, Headers, ImperativeError, ImperativeExpect, IO, Logger,
    TaskProgress, IHeaderContent, IOptionsFullResponse, IRestClientResponse
} from "@zowe/imperative";
import * as fs from "fs";
import * as path from "path";
import * as util from "util";

import { ZosmfHeaders, ZosmfRestClient, asyncPool } from "@zowe/core-for-zowe-sdk";
import { ZosFilesConstants } from "../../constants/ZosFiles.constants";
import { ZosFilesMessages } from "../../constants/ZosFiles.messages";

import { IZosFilesResponse } from "../../doc/IZosFilesResponse";
import { ZosFilesUtils } from "../../utils/ZosFilesUtils";
import { List } from "../list";
import { IUploadOptions } from "./doc/IUploadOptions";
import { IUploadResult } from "./doc/IUploadResult";
import { Create } from "../create";
import { IUploadFile } from "./doc/IUploadFile";
import { IUploadDir } from "./doc/IUploadDir";
import { Utilities, Tag } from "../utilities";
import { Readable } from "stream";
import { CLIENT_PROPERTY } from "../../doc/types/ZosmfRestClientProperties";
import { TransferMode } from "../../utils/ZosFilesAttributes";
import * as util from "util";
import { inspect } from "util";

export class Upload {

    /**
     * Upload content from file to data set
     * @param {AbstractSession} session      - z/OS connection info
     * @param {string}          inputFile    - path to a file
     * @param {string}          dataSetName  - Name of the data set to write to
     * @param {IUploadOptions}  [options={}] - Uploading options
     *
     * @return {Promise<IZosFilesResponse>} A response indicating the out come
     *
     * @throws {ImperativeError} When encounter error scenarios.
     *
     */
    public static async fileToDataset(session: AbstractSession,
        inputFile: string,
        dataSetName: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        this.log.info(`Uploading file ${inputFile} to ${dataSetName}`);

        ImperativeExpect.toNotBeNullOrUndefined(inputFile, ZosFilesMessages.missingInputFile.message);
        ImperativeExpect.toNotBeNullOrUndefined(dataSetName, ZosFilesMessages.missingDatasetName.message);
        ImperativeExpect.toNotBeEqual(dataSetName, "", ZosFilesMessages.missingDatasetName.message);

        const promise = new Promise((resolve, reject) => {
            fs.lstat(inputFile, (err, stats) => {
                if (err == null && stats.isFile()) {
                    resolve(true);
                } else if (err == null) {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.missingInputFile.message
                        })
                    );
                } else {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.nodeJsFsError.message,
                            additionalDetails: err.toString(),
                            causeErrors: err
                        })
                    );
                }
            });
        });

        await promise;
        return this.pathToDataSet(session, inputFile, dataSetName, options);
    }

    /**
     * Upload content from a directory to a PDS
     * @param {AbstractSession} session      - z/OS connection info
     * @param {string}          inputDir     - path to a file
     * @param {string}          dataSetName  - Name of the data set to write to
     * @param {IUploadOptions}  [options={}] - Uploading options
     *
     * @return {Promise<IZosFilesResponse>} A response indicating the out come
     *
     * @throws {ImperativeError} When encounter error scenarios.
     *
     */
    public static async dirToPds(session: AbstractSession,
        inputDir: string,
        dataSetName: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        this.log.info(`Uploading directory ${inputDir} to ${dataSetName}`);

        ImperativeExpect.toNotBeNullOrUndefined(inputDir, ZosFilesMessages.missingInputDir.message);
        ImperativeExpect.toNotBeNullOrUndefined(dataSetName, ZosFilesMessages.missingDatasetName.message);
        ImperativeExpect.toNotBeEqual(dataSetName, "", ZosFilesMessages.missingDatasetName.message);

        const promise = new Promise((resolve, reject) => {
            fs.lstat(inputDir, (err, stats) => {
                if (err == null && !stats.isFile()) {
                    resolve(true);
                } else if (err == null) {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.pathIsNotDirectory.message
                        })
                    );
                } else {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.nodeJsFsError.message,
                            additionalDetails: err.toString(),
                            causeErrors: err
                        })
                    );
                }
            });
        });

        await promise;

        if (!IO.isDir(inputDir)) {
            throw new ImperativeError({
                msg: ZosFilesMessages.missingInputDir.message
            });
        }

        return this.pathToDataSet(session, inputDir, dataSetName, options);
    }

    /**
     * Writing data buffer to a data set.
     * @param {AbstractSession} session      - z/OS connection info
     * @param {Buffer}          fileBuffer   - Data buffer to be written
     * @param {string}          dataSetName  - Name of the data set to write to
     * @param {IUploadOptions}  [options={}] - Uploading options
     *
     * @return {Promise<IZosFilesResponse>} A response indicating the outcome
     *
     * @throws {ImperativeError} When encounter error scenarios.
     */
    public static async bufferToDataSet(session: AbstractSession,
        fileBuffer: Buffer,
        dataSetName: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {

        ImperativeExpect.toNotBeNullOrUndefined(dataSetName, ZosFilesMessages.missingDatasetName.message);

        // Construct zOSMF REST endpoint.
        let endpoint = ZosFilesConstants.RESOURCE + ZosFilesConstants.RES_DS_FILES;
        if (options.volume) {
            endpoint += `/-(${options.volume})`;
        }
        endpoint = EncodeUri.encUriPathForZos(session, endpoint + "/" + dataSetName);

        // Construct request header parameters
        const reqHeaders: IHeaderContent[] = this.generateHeadersBasedOnOptions(options);

        if (!options.binary) {
            fileBuffer = ZosFilesUtils.normalizeNewline(fileBuffer);
        }

        // Options to use the buffer to write a file
        const requestOptions: IOptionsFullResponse = {
            resource: endpoint,
            reqHeaders,
            writeData: fileBuffer
        };

        // If requestor needs etag, add header + get "response" back
        if (options.returnEtag) {
            requestOptions.dataToReturn = [CLIENT_PROPERTY.response];
        }
        const uploadRequest: IRestClientResponse = await ZosmfRestClient.putExpectFullResponse(session, requestOptions);

        const maxBufferPreviewSize = 10;
        // By default, apiResponse is empty when uploading
        const apiResponse: any = {
            success: true,
            from:
                fileBuffer.length > maxBufferPreviewSize
                    ? inspect(
                        fileBuffer.subarray(0, maxBufferPreviewSize)
                    ).slice(0, -1) + "...>"
                    : inspect(fileBuffer),
            to: dataSetName,
        };

        // Return Etag in apiResponse, if requested
        if (options.returnEtag) {
            apiResponse.etag = uploadRequest.response.headers.etag;
        }

        return {
            success: true,
            commandResponse: ZosFilesMessages.dataSetUploadedSuccessfully.message,
            apiResponse
        };
    }

    /**
     * Writing data buffer to a data set.
     * @param {AbstractSession} session      - z/OS connection info
     * @param {Buffer}          fileBuffer   - Data buffer to be written
     * @param {string}          dataSetName  - Name of the data set to write to
     * @param {IUploadOptions}  [options={}] - Uploading options
     *
     * @return {Promise<IZosFilesResponse>} A response indicating the out come
     *
     * @throws {ImperativeError} When encounter error scenarios.
     */
    public static async streamToDataSet(session: AbstractSession,
        fileStream: Readable,
        dataSetName: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {

        ImperativeExpect.toNotBeNullOrUndefined(dataSetName, ZosFilesMessages.missingDatasetName.message);

        // Construct zOSMF REST endpoint.
        let endpoint = ZosFilesConstants.RESOURCE + ZosFilesConstants.RES_DS_FILES;
        if (options.volume) {
            endpoint += `/-(${options.volume})`;
        }
        endpoint = EncodeUri.encUriPathForZos(session, endpoint + "/" + dataSetName);

        // Construct request header parameters
        const reqHeaders: IHeaderContent[] = this.generateHeadersBasedOnOptions(options);

        const requestOptions: IOptionsFullResponse = {
            resource: endpoint,
            reqHeaders,
            requestStream: fileStream,
            normalizeRequestNewLines: !(options.binary || options.record) /* only normalize newlines if we are not uploading in binary*/,
            task: options.task
        };

        // If requestor needs etag, add header + get "response" back
        if (options.returnEtag) {
            requestOptions.dataToReturn = [CLIENT_PROPERTY.response];
        }

        const uploadRequest: IRestClientResponse = await ZosmfRestClient.putExpectFullResponse(session, requestOptions);

        // By default, apiResponse is empty when uploading
        const apiResponse: any = {
            success: true,
            from: inspect(fileStream, { showHidden: false, depth: -1 }),
            to: dataSetName
        };

        // Return Etag in apiResponse, if requested
        if (options.returnEtag) {
            apiResponse.etag = uploadRequest.response.headers.etag;
        }

        return {
            success: true,
            commandResponse: ZosFilesMessages.dataSetUploadedSuccessfully.message,
            apiResponse
        };
    }

    /**
     * Upload content from input path to dataSet or PDS members
     * @param {AbstractSession} session      - z/OS connection info
     * @param {string}          inputPath    - User input path to file or directory
     * @param {string}          dataSetName  - Name of the data set to write to
     * @param {IUploadOptions}  [options={}] - Uploading options
     *
     * @param task - use this to be updated on the current status of the upload operation
     * @return {Promise<IZosFilesResponse>} A response indicating the out come
     *
     * @throws {ImperativeError} When encounter error scenarios.
     *
     * @example pathToDataSet(session, "file.txt", "ps.name")
     * @example pathToDataset(session, "file.txt", "psd.name(member)")
     * @example pathToDataSet(session, "directory", "pds.name")
     * @example pathToDataset(session, "/full/path/file.txt", "ps.name")
     *
     * Note:
     * This method does everything needed to do from checking if path is file or directory
     * and if data set is sequential file or PDS to determine what name to be used when
     * upload content to data set.  All you have to specify is a directory and a dsname.
     */
    public static async pathToDataSet(session: AbstractSession,
        inputPath: string,
        dataSetName: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {

        this.log.info(`Uploading path ${inputPath} to ${dataSetName}`);

        ImperativeExpect.toNotBeNullOrUndefined(dataSetName, ZosFilesMessages.missingDatasetName.message);
        ImperativeExpect.toNotBeEqual(dataSetName, "", ZosFilesMessages.missingDatasetName.message);

        let memberName: string = "";
        let uploadingFile: string = "";
        let uploadingDsn: string = "";

        let isUploadToPds: boolean = false;
        const results: IUploadResult[] = [];


        // Check and make sure that data set name does not contain any masking character (%*).
        if (ZosFilesUtils.isDataSetNameContainMasking(dataSetName)) {
            throw new ImperativeError({
                msg: ZosFilesMessages.unsupportedMaskingInDataSetName.message
            });
        }

        // From the input path, retrieve the list of all files that we are trying to upload.
        // If input is a file, the return is an array of 1 element,
        // If input is a directory, the return will be an array of all of it files.
        const uploadFileList: string[] = ZosFilesUtils.getFileListFromPath(inputPath);

        // Check if data set name is actually a PDS member.
        //   if it is, then we have to make sure that we do not try to upload a directory
        //   to a PDS member.
        if (dataSetName.endsWith(")")) {
            if (IO.isDir(inputPath)) {
                throw new ImperativeError({
                    msg: ZosFilesMessages.uploadDirectoryToDatasetMember.message
                });
            }

            memberName = dataSetName.substring(dataSetName.indexOf("(")).replace(/[()]/g, "");
            dataSetName = dataSetName.substring(0, dataSetName.indexOf("("));
        }


        // Retrieve the information on the input data set name to determine if it is a
        // sequential data set or PDS.
        const listResponse = await List.dataSet(session, dataSetName, {
            attributes: true, maxLength: 1, start: dataSetName,
            recall: "wait", volume: options.volume
        });
        if (listResponse.apiResponse != null && listResponse.apiResponse.returnedRows != null && listResponse.apiResponse.items != null) {
            // Look for the index of the data set in the response from the List API
            const dsnameIndex = listResponse.apiResponse.returnedRows === 0 ? -1 :
                listResponse.apiResponse.items.findIndex((ds: any) => ds.dsname.toUpperCase() === dataSetName.toUpperCase());
            if (dsnameIndex === -1) {
                throw new ImperativeError({
                    msg: util.format(ZosFilesMessages.destinationDataSetNotFound.message, dataSetName),
                });
            } else {
                // If dsnameIndex === -1, it means we could not find the given data set.
                // We will attempt the upload anyways so that we can forward/throw the proper error from z/OS MF
                const dsInfo = listResponse.apiResponse.items[dsnameIndex];
                if (dsInfo.dsorg?.startsWith("PO")) {
                    isUploadToPds = true;
                }
                else {
                    // if loading to a physical sequential data set we are trying to upload a member or members
                    if (uploadFileList.length > 1 ) {
                        throw new ImperativeError({
                            msg: ZosFilesMessages.uploadDirectoryToPhysicalSequentialDataSet.message
                        });
                    } else if (memberName.length > 0){
                        throw new ImperativeError({
                            msg: ZosFilesMessages.uploadMemberToPhysicalSequentialDataSet.message
                        });
                    }
                }
            }
        }

        // Loop through the array of upload file and perform upload one file at a time.
        // The reason we can not perform this task in parallel is because the Enqueueing on a PDS.  It will
        // result will random errors when trying to upload to multiple member of the same PDS at the same time.
        // This also allow us to break out as soon as the first error is encounter instead of wait until the
        // entire list is processed.
        try {
            let uploadError;
            let uploadsInitiated = 0;
            for (const file of uploadFileList) {
                uploadingFile = file;
                uploadingDsn = dataSetName;

                if (isUploadToPds) {

                    if (memberName.length === 0) {
                        uploadingDsn = `${uploadingDsn}(${ZosFilesUtils.generateMemberName(uploadingFile)})`;
                    } else {
                        uploadingDsn = `${uploadingDsn}(${memberName})`;
                    }
                }
                uploadingDsn = uploadingDsn.toUpperCase();

                if (options.task != null) {
                    // update the progress bar if any
                    const LAST_FIFTEEN_CHARS = -15;
                    const abbreviatedFile = uploadingFile.slice(LAST_FIFTEEN_CHARS);
                    options.task.statusMessage = "Uploading... " + abbreviatedFile;
                    options.task.percentComplete = Math.floor(TaskProgress.ONE_HUNDRED_PERCENT *
                        (uploadsInitiated / uploadFileList.length));
                    uploadsInitiated++;
                }

                if (uploadError === undefined) {
                    try {
                        // read payload from file
                        const uploadStream = IO.createReadStream(uploadingFile);

                        const streamUploadOptions = JSON.parse(JSON.stringify(options)); // copy the options
                        if (uploadFileList.length > 1) {
                            // don't update the progress bar in the streamToDataSet function if we
                            // are uploading more than one file because we already update it  with the member name
                            delete streamUploadOptions.task;
                        }
                        const result = await this.streamToDataSet(session, uploadStream, uploadingDsn, streamUploadOptions);
                        this.log.info(`Success Uploaded data From ${uploadingFile} To ${uploadingDsn}`);
                        const toBePushed: IUploadResult = {
                            success: result.success,
                            from: uploadingFile,
                            to: uploadingDsn
                        };
                        if (options.returnEtag) {
                            toBePushed.etag = result.apiResponse.etag;
                        }
                        results.push(toBePushed);
                    } catch (err) {
                        this.log.error(`Failure Uploading data From ${uploadingFile} To ${uploadingDsn}`);
                        results.push({
                            success: false,
                            from: uploadingFile,
                            to: uploadingDsn,
                            error: err
                        });
                        uploadError = err;
                    }
                } else {
                    results.push({
                        success: undefined,
                        from: uploadingFile,
                        to: uploadingDsn
                    });
                }
            }
            if (uploadError) {
                throw uploadError;
            }

            return {
                success: true,
                commandResponse: ZosFilesMessages.dataSetUploadedSuccessfully.message,
                apiResponse: results
            };

        } catch (error) {
            return {
                success: false,
                commandResponse: error.message,
                apiResponse: results
            };
        }
    }

    /**
     * Upload content to USS file
     * @param {AbstractSession} session - z/OS connection info
     * @param {string} ussname          - Name of the USS file to write to
     * @param {Buffer} fileBuffer       - Data to be written
     * @param {IUploadOptions}  [options={}] - Uploading options
     * @returns {Promise<IZosFilesResponse>}
     */
    public static async bufferToUssFile(session: AbstractSession,
        ussname: string,
        fileBuffer: Buffer,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        ImperativeExpect.toNotBeEqual(options.record, true, ZosFilesMessages.unsupportedDataType.message);
        options.binary = options.binary ? options.binary : false;
        ImperativeExpect.toNotBeNullOrUndefined(ussname, ZosFilesMessages.missingUSSFileName.message);
        const origUssname = ussname;
        const reqHeaders: IHeaderContent[] = this.generateHeadersBasedOnOptions(options, "buffer");

        if (!options.binary) {
            fileBuffer = ZosFilesUtils.normalizeNewline(fileBuffer);
        }

        // Options to use the buffer to write a file
        const requestOptions: IOptionsFullResponse = {
            resource: EncodeUri.encUriPathForUss(session,
                ZosFilesConstants.RESOURCE + ZosFilesConstants.RES_USS_FILES + "/" + ussname
            ),
            reqHeaders,
            writeData: fileBuffer
        };

        // If requestor needs etag, add header + get "response" back
        if (options.returnEtag) {
            requestOptions.dataToReturn = [CLIENT_PROPERTY.response];
        }
        const uploadRequest: IRestClientResponse = await ZosmfRestClient.putExpectFullResponse(session, requestOptions);

        const maxBufferPreviewSize = 10;
        // By default, apiResponse is empty when uploading
        const apiResponse: any = {
            success: true,
            from:
                fileBuffer.length > maxBufferPreviewSize
                    ? inspect(
                        fileBuffer.subarray(0, maxBufferPreviewSize)
                    ).slice(0, -1) + "...>"
                    : inspect(fileBuffer),
            to: origUssname,
        };

        // Return Etag in apiResponse, if requested
        if (options.returnEtag) {
            apiResponse.etag = uploadRequest.response.headers.etag;
        }

        if (options.encoding != null) {
            await Utilities.chtag(session, origUssname, Tag.TEXT, options.encoding,
                options.responseTimeout, options.tsoAccount, options.tsoProcedure);
        } else if (options.binary) {
            await Utilities.chtag(session, origUssname, Tag.BINARY, undefined,
                options.responseTimeout, options.tsoAccount, options.tsoProcedure);
        }

        return {
            success: true,
            commandResponse: ZosFilesMessages.dataSetUploadedSuccessfully.message,
            apiResponse
        };
    }

    /**
     * Upload content to USS file
     * @param {AbstractSession} session - z/OS connection info
     * @param {string} ussname          - Name of the USS file to write to
     * @param {Stream} uploadStream          - Data to be written
     * @param {IUploadOptions}  [options={}] - Uploading options
     * @returns {Promise<IZosFilesResponse>} - A response indicating the outcome
     */
    public static async streamToUssFile(session: AbstractSession,
        ussname: string,
        uploadStream: Readable,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        ImperativeExpect.toNotBeNullOrUndefined(ussname, ZosFilesMessages.missingUSSFileName.message);
        ImperativeExpect.toNotBeEqual(options.record, true, ZosFilesMessages.unsupportedDataType.message);
        const origUssname = ussname;
        const reqHeaders: IHeaderContent[] = this.generateHeadersBasedOnOptions(options, "stream");

        // Options to use the stream to write a file
        const restOptions: IOptionsFullResponse = {
            resource: EncodeUri.encUriPathForUss(session,
                ZosFilesConstants.RESOURCE + ZosFilesConstants.RES_USS_FILES + "/" + ussname
            ),
            reqHeaders,
            requestStream: uploadStream,
            normalizeRequestNewLines: !options.binary /* only normalize newlines if we are not in binary mode*/
        };

        // If requestor needs etag, add header + get "response" back
        if (options.returnEtag) {
            restOptions.dataToReturn = [CLIENT_PROPERTY.response];
        }
        const uploadRequest: IRestClientResponse = await ZosmfRestClient.putExpectFullResponse(session, restOptions);

        if (options.encoding != null) {
            await Utilities.chtag(session, origUssname, Tag.TEXT, options.encoding,
                options.responseTimeout, options.tsoAccount, options.tsoProcedure);
        } else if (options.binary) {
            await Utilities.chtag(session, origUssname, Tag.BINARY, undefined,
                options.responseTimeout, options.tsoAccount, options.tsoProcedure);
        }

        // By default, apiResponse is empty when uploading
        const apiResponse: any = {
            success: true,
            from: inspect(uploadStream, { showHidden: false, depth: -1 }),
            to: origUssname
        };

        // Return Etag in apiResponse, if requested
        if (options.returnEtag) {
            apiResponse.etag = uploadRequest.response.headers.etag;
        }
        return {
            success: true,
            commandResponse: ZosFilesMessages.dataSetUploadedSuccessfully.message,
            apiResponse
        };
    }

    /**
     * Upload content from a local file to remote USS file
     * @param session   - z/OS connection info
     * @param inputFile - Path to local file
     * @param ussname   - Name of USS file to write to
     * @param options   - Uploading options
     * @returns {Promise<IZosFilesResponse>} - A response indicating the outcome
     */
    public static async fileToUssFile(session: AbstractSession,
        inputFile: string,
        ussname: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        ImperativeExpect.toNotBeNullOrUndefined(inputFile, ZosFilesMessages.missingInputFile.message);
        ImperativeExpect.toNotBeNullOrUndefined(ussname, ZosFilesMessages.missingUSSFileName.message);
        ImperativeExpect.toNotBeEqual(ussname, "", ZosFilesMessages.missingUSSFileName.message);
        ImperativeExpect.toNotBeEqual(options.record, true, ZosFilesMessages.unsupportedDataType.message);

        // User knows the target is already a file
        const skipDirCheck = options.skipDirectoryCheck === true;

        // Check if ussname is a directory (ends with '/') or if it exists as a directory on z/OS
        const isUssDirectory = ussname.endsWith('/');

        // If path ends with '/', it's a directory - append the filename
        if (isUssDirectory) {
            const baseName = path.basename(inputFile);
            ussname = path.posix.join(ussname, baseName);
        } else if (!skipDirCheck && !options.makeDir) {
            try {
                const existsAsDir = await this.isDirectoryExist(session, ussname);
                if (existsAsDir) {
                    const baseName = path.basename(inputFile);
                    if (path.posix.basename(ussname) !== baseName) {
                        ussname = path.posix.join(ussname, baseName);
                    }
                }
            } catch {
                // Directory check failed, continue with ussname as-is
            }
        }

        if (options.makeDir) {
            const parentDir = path.posix.dirname(ussname);

            if (!parentDir || parentDir === ussname || parentDir === '.') {
                throw new ImperativeError({
                    msg: "Invalid parent directory resolution for USS upload"
                });
            }

            await this.createDirectoriesRecursively(session, parentDir, skipDirCheck);
        }

        const promise = new Promise((resolve, reject) => {
            fs.lstat(inputFile, (err, stats) => {
                if (err == null && stats.isFile()) {
                    resolve(true);
                } else if (err == null) {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.missingInputFile.message
                        })
                    );
                } else {
                    reject(
                        new ImperativeError({
                            msg: ZosFilesMessages.nodeJsFsError.message,
                            additionalDetails: err.toString(),
                            causeErrors: err
                        })
                    );
                }
            });
        });

        await promise;

        // read payload from file
        const uploadStream = IO.createReadStream(inputFile);

        const request = await this.streamToUssFile(session, ussname, uploadStream, options);
        const result: IUploadResult = {
            success: true,
            from: inputFile,
            to: ussname
        };

        // Return Etag in apiResponse, if requested
        if (options.returnEtag) {
            result.etag = request.apiResponse.etag;
        }
        return {
            success: true,
            commandResponse: ZosFilesMessages.ussFileUploadedSuccessfully.message,
            apiResponse: result
        };
    }

    private static async createDirectoriesRecursively(
        session: AbstractSession,
        dirPath: string,
        skipCheck: boolean = false
    ): Promise<void> {
        while (dirPath.endsWith('/')) {
            dirPath = dirPath.slice(0, -1);
        }
        if (!dirPath || dirPath === '/' || dirPath === '.' || dirPath === '/u') return;

        const parentDir = path.posix.dirname(dirPath);
        if (parentDir === dirPath) return;

        await this.createDirectoriesRecursively(session, parentDir, skipCheck);

        if (skipCheck) {
            await Create.uss(session, dirPath, "directory").catch((err) => {
                if (err?.mDetails?.msg?.includes("already exists")) {
                    return;
                }
                // Provide a more descriptive error message when directory creation fails
                const errorMsg = err?.mDetails?.msg || err?.message || "";
                let helpText = "Verify that the parent path exists and is a valid directory.";

                // Check if error indicates a file exists where we're trying to create a directory
                if (errorMsg.includes("Not a directory") || errorMsg.includes("EDC5135I")) {
                    helpText = "A file may exist in the path where a directory is expected. " +
                        "Check that all path components are directories, not files.";
                }

                throw new ImperativeError({
                    msg: `Failed to create directory "${dirPath}". ${errorMsg}. ${helpText}`,
                    causeErrors: err
                });
            });
        } else {
            const exists = await this.isDirectoryExist(session, dirPath).catch(() => false);
            if (!exists) {
                await Create.uss(session, dirPath, "directory");
            }
        }
    }

    /**
     * Upload local directory to USS directory
     * @param {AbstractSession} session - z/OS connection info
     * @param {string} inputDirectory   - the path of local directory
     * @param {string} ussname          - the name of uss folder
     * @param {IUploadOptions} [options={}]   - Uploading options
     * @returns {Promise<IZosFilesResponse>}
     */
    public static async dirToUSSDir(session: AbstractSession,
        inputDirectory: string,
        ussname: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        ImperativeExpect.toNotBeNullOrUndefined(inputDirectory, ZosFilesMessages.missingInputDirectory.message);
        ImperativeExpect.toNotBeEqual(inputDirectory, "", ZosFilesMessages.missingInputDirectory.message);
        ImperativeExpect.toNotBeNullOrUndefined(ussname, ZosFilesMessages.missingUSSDirectoryName.message);
        ImperativeExpect.toNotBeEqual(ussname, "", ZosFilesMessages.missingUSSDirectoryName.message);
        ImperativeExpect.toNotBeEqual(options.record, true, ZosFilesMessages.unsupportedDataType.message);

        // Set default values for options
        options.binary = options.binary == null ? false : options.binary;
        options.recursive = options.recursive == null ? false : options.recursive;
        const maxConcurrentRequests = options.maxConcurrentRequests == null ? 1 : options.maxConcurrentRequests;
        try {
            // Check if inputDirectory is directory
            if (!IO.isDir(inputDirectory)) {
                throw new ImperativeError({
                    msg: ZosFilesMessages.missingInputDirectory.message
                });
            }

            // Check if provided unix directory exists
            const isDirectoryExist = await this.isDirectoryExist(session, ussname);
            if (!isDirectoryExist) {
                await Create.uss(session, ussname, "directory");
            }

            // initialize array for the files to be uploaded
            const filesArray: IUploadFile[] = [];

            // getting list of files from directory
            const files = ZosFilesUtils.getFileListFromPath(inputDirectory, false, !options.includeHidden);
            // building list of files with full path and transfer mode
            files.forEach((file) => {
                let tempBinary = options.binary;
                // check if filesMap is specified, and verify if file is in the list
                if (options.filesMap) {
                    if (options.filesMap.fileNames.indexOf(file) > -1) {
                        // if file is in list, assign binary mode from mapping
                        tempBinary = options.filesMap.binary;
                    }
                }
                // update the array
                filesArray.push({
                    binary: tempBinary,
                    fileName: file
                });
            });

            let uploadsInitiated = 0;
            const createFileUploadPromise = (file: IUploadFile) => {
                // update the progress bar if any
                if (options.task != null) {
                    options.task.statusMessage = "Uploading... " + this.formatStringForDisplay(file.fileName);
                    options.task.percentComplete = Math.floor(TaskProgress.ONE_HUNDRED_PERCENT *
                        (uploadsInitiated / filesArray.length));
                    uploadsInitiated++;
                }
                const fileName = path.normalize(path.join(inputDirectory, file.fileName));
                const ussFilePath = path.posix.join(ussname, file.fileName);
                return this.uploadFile(session, fileName, ussFilePath,
                    { ...options, binary: file.binary });
            };

            if (maxConcurrentRequests === 0) {
                await Promise.all(filesArray.map(createFileUploadPromise));
            } else {
                await asyncPool(maxConcurrentRequests, filesArray, createFileUploadPromise);
            }

            const result: IUploadResult = {
                success: true,
                from: inputDirectory,
                to: ussname
            };
            return {
                success: true,
                commandResponse: ZosFilesMessages.ussDirUploadedSuccessfully.message,
                apiResponse: result
            };
        } catch (error) {
            Logger.getAppLogger().error(error);

            throw error;
        }
    }

    /**
     * Check if USS directory exists
     * @param {AbstractSession} session - z/OS connection info
     * @param {string} ussname          - the name of uss folder
     * @return {Promise<boolean>}
     */
    public static async isDirectoryExist(session: AbstractSession, ussname: string): Promise<boolean> {
        try {
            const response: any = await ZosmfRestClient.getExpectJSON(session,
                ZosFilesConstants.RESOURCE + ZosFilesConstants.RES_USS_FILES +
                `?path=${EncodeUri.encUriQueryForUss(ussname)}`,
                [ZosmfHeaders.ACCEPT_ENCODING]
            );
            if (response.items && response.items.length > 0) {
                return response.items[0].mode?.startsWith("d") ?? false;
            }
        } catch (err) {
            if (err) {
                return false;
            }
        }
        return false;
    }

    /**
     * Upload directory to USS recursively
     * @param {AbstractSession} session       - z/OS connection info
     * @param {string} inputDirectory         - the path of local directory
     * @param {string} ussname                - the name of uss folder
     * @param {IUploadOptions} [options={}]   - Uploading options
     * @return {null}
     */
    public static async dirToUSSDirRecursive(session: AbstractSession,
        inputDirectory: string,
        ussname: string,
        options: IUploadOptions = {}): Promise<IZosFilesResponse> {
        ImperativeExpect.toNotBeNullOrUndefined(inputDirectory, ZosFilesMessages.missingInputDirectory.message);
        ImperativeExpect.toNotBeEqual(inputDirectory, "", ZosFilesMessages.missingInputDirectory.message);
        ImperativeExpect.toNotBeNullOrUndefined(ussname, ZosFilesMessages.missingUSSDirectoryName.message);
        ImperativeExpect.toNotBeEqual(ussname, "", ZosFilesMessages.missingUSSDirectoryName.message);
        ImperativeExpect.toNotBeEqual(options.record, true, ZosFilesMessages.unsupportedDataType.message);

        // Set default values
        options.binary = options.binary == null ? false : options.binary;
        const maxConcurrentRequests = options.maxConcurrentRequests == null ? 1 : options.maxConcurrentRequests;

        // initialize arrays for the files and directories to be uploaded
        const filesArray: IUploadFile[] = [];
        let directoriesArray: IUploadDir[] = [];

        // Check if inputDirectory is directory
        if (!IO.isDir(inputDirectory)) {
            throw new ImperativeError({
                msg: ZosFilesMessages.missingInputDirectory.message
            });
        }

        // Check if provided unix directory exists
        const isDirectoryExist = await this.isDirectoryExist(session, ussname);
        if (!isDirectoryExist) {
            await Create.uss(session, ussname, "directory");
        }

        // getting list of files and sub-directories
        directoriesArray = Upload.getDirs(inputDirectory);

        if (options.attributes) {
            directoriesArray = directoriesArray.filter((dir: IUploadDir) => {
                return options.attributes.fileShouldBeUploaded(dir.fullPath);
            });
        }

        const files = ZosFilesUtils.getFileListFromPath(inputDirectory, false, !options.includeHidden);

        files.forEach((file) => {
            let tempBinary = options.binary;
            // check if filesMap is specified, and verify if file is in the list
            if (options.filesMap) {
                if (options.filesMap.fileNames.indexOf(file) > -1) {
                    // if file is in list, assign binary mode from mapping
                    tempBinary = options.filesMap.binary;
                }
            }
            // update the array
            filesArray.push({
                binary: tempBinary,
                fileName: file
            });
        });

        // create the directories
        if (directoriesArray.length > 0) {
            const createDirUploadPromise = async (dir: IUploadDir) => {
                const tempUssname = path.posix.join(ussname, dir.dirName);
                const isDirectoryExists = await this.isDirectoryExist(session, tempUssname);
                if (!isDirectoryExists) {
                    return Create.uss(session, tempUssname, "directory");
                }
            };

            if (maxConcurrentRequests === 0) {
                await Promise.all(directoriesArray.map(createDirUploadPromise));
            } else {
                await asyncPool(maxConcurrentRequests, directoriesArray, createDirUploadPromise);
            }
        }

        for (const elem of directoriesArray) {
            await this.dirToUSSDirRecursive(session,
                elem.fullPath,
                path.posix.join(ussname, elem.dirName),
                options);
        }

        // upload the files
        if (filesArray.length > 0) {
            let uploadsInitiated = 0;
            const createUploadPromise = (file: IUploadFile) => {
                // update the progress bar if any
                if (options.task != null) {
                    options.task.statusMessage = "Uploading... " + this.formatStringForDisplay(file.fileName);
                    options.task.percentComplete = Math.floor(TaskProgress.ONE_HUNDRED_PERCENT *
                        (uploadsInitiated / filesArray.length));
                    uploadsInitiated++;
                }
                const filePath = path.normalize(path.join(inputDirectory, file.fileName));
                const ussFilePath = path.posix.join(ussname, file.fileName);
                return this.uploadFile(session, filePath, ussFilePath,
                    { ...options, binary: file.binary });
            };
            if (maxConcurrentRequests === 0) {
                await Promise.all(filesArray.map(createUploadPromise));
            } else {
                await asyncPool(maxConcurrentRequests, filesArray, createUploadPromise);
            }
        }

        const result: IUploadResult = {
            success: true,
            from: inputDirectory,
            to: ussname
        };

        return {
            success: true,
            commandResponse: ZosFilesMessages.ussDirUploadedSuccessfully.message,
            apiResponse: result
        };
    }

    public static async uploadFile(
        session: AbstractSession,
        localPath: string,
        ussPath: string,
        options: IUploadOptions
    ): Promise<IZosFilesResponse> {
        const tempOptions: IUploadOptions = { ...options };
        if (options.attributes) {
            if (!options.attributes.fileShouldBeUploaded(localPath)) {
                const skipMsg = util.format(ZosFilesMessages.ussFileUploadSkipped.message, localPath);
                this.log.info(skipMsg);
                return {
                    success: true,
                    commandResponse: skipMsg
                };
            }
            tempOptions.binary = options.attributes.getFileTransferMode(localPath, options.binary) === TransferMode.BINARY;
            const remoteEncoding = options.attributes.getRemoteEncoding(localPath);

            if (remoteEncoding === Tag.BINARY) tempOptions.encoding = undefined;
            else if (remoteEncoding !== null) tempOptions.encoding = remoteEncoding;

            if (!tempOptions.binary) {
                tempOptions.localEncoding = options.attributes.getLocalEncoding(localPath);
            }
        } else if (options.filesMap?.fileNames.indexOf(path.basename(localPath)) > -1) {
            tempOptions.binary = options.filesMap.binary;

            // Reset encoding to undefined if binary is true to avoid file tagging issues
            if (tempOptions.binary) tempOptions.encoding = undefined;
        }

        return await this.fileToUssFile(session, localPath, ussPath, tempOptions);
    }

    /**
     * Get Log
     * @returns {Logger} applicationLogger.
     */
    private static get log(): Logger {
        return Logger.getAppLogger();
    }


    /**
     * Checks if a given directory has sub-directories or not
     * @param {string} dirPath full-path for the directory to check
     */
    private static hasDirs(dirPath: string): boolean {
        const directories = fs.readdirSync(dirPath).filter((file) => IO.isDir(path.normalize(path.join(dirPath, file))));
        if (directories.length === 0) {
            return false;
        } else {
            return true;
        }
    }

    /**
     * Returns an array of sub-directories objects, containing directory name, and full path specification
     * @param dirPath full-path for the directory to check
     */
    private static getDirs(dirPath: string): IUploadDir[] {
        const response: IUploadDir[] = [];
        if (Upload.hasDirs(dirPath)) {
            const directories = fs.readdirSync(dirPath).filter((file) => IO.isDir(path.normalize(path.join(dirPath, file))));
            for (let index = 0; index < directories.length; index++) {
                const dirFullPath = path.normalize(path.join(dirPath, directories[index]));
                response.push({
                    dirName: directories[index],
                    fullPath: dirFullPath
                });
            }
        }
        return response;
    }

    /**
     * helper function to prepare file names for display on progress bar
     * @param stringInput string input to be formated
     */
    private static formatStringForDisplay(stringInput: string): string {
        const LAST_FIFTEEN_CHARS = -15;
        const stringToDisplay: string = stringInput.split(path.sep).splice(-1, 1).toString().slice(LAST_FIFTEEN_CHARS);
        const result: string = stringToDisplay === "" ? "all files" : stringToDisplay;

        return result;
    }

    /**
     * helper function to generate the headers based on the options used
     * @param {IUploadOptions} options - upload options
     * @param {string} context         - context method from where you call this function (can be "buffer", "stream" or undefined)
     */
    private static generateHeadersBasedOnOptions(options: IUploadOptions, context?: string): IHeaderContent[] {
        const reqHeaders: IHeaderContent[] = [];

        switch (context) {
            case "stream":
            case "buffer":
                if (options.binary) {
                    reqHeaders.push(ZosmfHeaders.OCTET_STREAM);
                    reqHeaders.push(ZosmfHeaders.X_IBM_BINARY);
                } else if (options.record) {
                    reqHeaders.push(ZosmfHeaders.X_IBM_RECORD);
                } else {
                    if (options.encoding) {
                        const keys: string[] = Object.keys(ZosmfHeaders.X_IBM_TEXT);
                        const value = ZosmfHeaders.X_IBM_TEXT[keys[0]] + ZosmfHeaders.X_IBM_TEXT_ENCODING + options.encoding;
                        const header: any = Object.create(ZosmfHeaders.X_IBM_TEXT);
                        header[keys[0]] = value;
                        reqHeaders.push(header);
                    } else {
                        reqHeaders.push(ZosmfHeaders.X_IBM_TEXT);
                    }
                    if (options.localEncoding) {
                        reqHeaders.push({ [Headers.CONTENT_TYPE]: options.localEncoding });
                    } else {
                        reqHeaders.push(ZosmfHeaders.TEXT_PLAIN);
                    }
                }
                reqHeaders.push(ZosmfHeaders.ACCEPT_ENCODING);
                if (options.responseTimeout != null) {
                    reqHeaders.push({ [ZosmfHeaders.X_IBM_RESPONSE_TIMEOUT]: options.responseTimeout.toString() });
                }
                break;
            default: {
                const headers = ZosFilesUtils.generateHeadersBasedOnOptions(options);
                const contentTypeHeaders = [...Object.keys(ZosmfHeaders.X_IBM_BINARY),
                    ...Object.keys(ZosmfHeaders.X_IBM_RECORD),
                    ...Object.keys(ZosmfHeaders.X_IBM_TEXT)];
                if (!headers.find((x) => contentTypeHeaders.includes(Object.keys(x)[0]))) {
                    reqHeaders.push(ZosmfHeaders.X_IBM_TEXT);
                }
                reqHeaders.push(...headers);
                break;
            }
        }

        // Migrated recall options
        if (options.recall) {
            switch (options.recall.toLowerCase()) {
                case "wait":
                    reqHeaders.push(ZosmfHeaders.X_IBM_MIGRATED_RECALL_WAIT);
                    break;
                case "nowait":
                    reqHeaders.push(ZosmfHeaders.X_IBM_MIGRATED_RECALL_NO_WAIT);
                    break;
                case "error":
                    reqHeaders.push(ZosmfHeaders.X_IBM_MIGRATED_RECALL_ERROR);
                    break;
                default:
                    reqHeaders.push(ZosmfHeaders.X_IBM_MIGRATED_RECALL_NO_WAIT);
                    break;
            }
        }

        if (options.etag) {
            reqHeaders.push({ "If-Match": options.etag });
        }

        if (options.returnEtag) {
            reqHeaders.push(ZosmfHeaders.X_IBM_RETURN_ETAG);
        }

        return reqHeaders.concat(ZosFilesUtils.generateTsoHeaders(options));
    }
}
