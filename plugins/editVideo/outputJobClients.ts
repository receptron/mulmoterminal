import { outputJobClient } from "./outputJobClient.js";
import { isPublishTextStatus, PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE } from "./publishTextStatus.js";
import { isThumbnailStatus, THUMBNAIL_CANCEL_ROUTE, THUMBNAIL_ROUTE, type ThumbnailAsked, type ThumbnailMade } from "./thumbnailStatus.js";

export const publishTextClient = outputJobClient({ route: PUBLISH_TEXT_ROUTE, cancelRoute: PUBLISH_TEXT_CANCEL_ROUTE }, isPublishTextStatus);

export const thumbnailClient = outputJobClient<ThumbnailMade, ThumbnailAsked>(
  { route: THUMBNAIL_ROUTE, cancelRoute: THUMBNAIL_CANCEL_ROUTE },
  isThumbnailStatus,
);
