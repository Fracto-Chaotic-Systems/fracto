// Facts about a media catalog record (image, video or audio), measured from its
// runtime file. Null means unknown. Shared by the asset service and the UI.
const fail = () => {
  throw Object.assign(new Error("invalid_media_metadata"), { status: 400 });
};
export const MEDIA_FORMATS = Object.freeze({
  image: ["jpg", "jpeg", "png", "webp", "gif"],
  video: ["mp4"],
  audio: ["mp3", "ogg", "wav"],
});
export const media_type_for_format = (format) =>
  Object.keys(MEDIA_FORMATS).find((type) =>
    MEDIA_FORMATS[type].includes(String(format).toLowerCase()),
  ) ?? null;

const KEYS = [
  "schema_version",
  "type",
  "format",
  "width",
  "height",
  "duration_s",
  "frame_rate",
  "video_codec",
  "audio_codec",
];
const dimension = (value) =>
  value === null || (Number.isInteger(value) && value > 0 && value <= 65536);
const positive = (value, max) =>
  value === null ||
  (typeof value === "number" &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= max);
const label = (value) =>
  value === null ||
  (typeof value === "string" && /^[a-z0-9_.-]{1,32}$/i.test(value));

export function validate_media_metadata(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== KEYS.length ||
    KEYS.some((key) => !Object.hasOwn(value, key)) ||
    value.schema_version !== 1 ||
    !Object.hasOwn(MEDIA_FORMATS, value.type) ||
    media_type_for_format(value.format) !== value.type ||
    !dimension(value.width) ||
    !dimension(value.height) ||
    !positive(value.duration_s, 86400) ||
    !positive(value.frame_rate, 1000) ||
    !label(value.video_codec) ||
    !label(value.audio_codec) ||
    (value.type === "audio" &&
      (value.width !== null ||
        value.height !== null ||
        value.video_codec !== null)) ||
    (value.type === "image" &&
      (value.duration_s !== null ||
        value.frame_rate !== null ||
        value.audio_codec !== null)) ||
    (value.type !== "image" && value.duration_s === null)
  )
    fail();
  return value;
}

// The media section of a record, or null for 3D model records.
export const media_metadata_or_null = (record) =>
  record?.model_category === "media"
    ? validate_media_metadata(record.media)
    : null;
