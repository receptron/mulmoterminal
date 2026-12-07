import { askJob, postJson, withVideoPath } from "./jobClient.js";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE, isPublishTextStatus, type PublishTextStatus } from "./publishTextStatus.js";

// The card's half of the publish text: start writing it, ask how it goes, stop it.

const ask = (url: string, init?: RequestInit): Promise<PublishTextStatus> => askJob(url, init, isPublishTextStatus);

export const startPublishText = (videoPath: string): Promise<PublishTextStatus> => ask(PUBLISH_TEXT_ROUTE, postJson({ videoPath }));

export const publishTextStatus = (videoPath: string): Promise<PublishTextStatus> => ask(withVideoPath(PUBLISH_TEXT_ROUTE, videoPath));

export const cancelPublishText = (videoPath: string): Promise<PublishTextStatus> => ask(PUBLISH_TEXT_CANCEL_ROUTE, postJson({ videoPath }));
