import { VOICE_LANGUAGE_AUTO, VOICE_LANGUAGE_LOCALE, type VoiceLanguage } from "../../src/composables/voiceLanguage.js";

/** The language a video is transcribed in, from voice input's setting. Only a language the user fixed there is used:
 *  the default, the browser's language, says who reads the page and not who speaks in the video, and whisper told the
 *  wrong one translates the speech, which also loses the filler words the cut looks for. */
export const transcriptionLanguage = (setting: VoiceLanguage): string => (setting === VOICE_LANGUAGE_LOCALE ? VOICE_LANGUAGE_AUTO : setting);
