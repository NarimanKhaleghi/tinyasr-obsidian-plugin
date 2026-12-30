import { describe, expect, it } from "vitest";
import { encodeWav16 } from "@/audio/wav";
import {
	AUDIO_FILE_EXTENSIONS,
	MEDIA_FILE_EXTENSIONS,
	VIDEO_FILE_EXTENSIONS,
	decodeAudioFile,
	fileExtension,
	isVideoFile,
} from "@/capture/file-capture";

describe("media file classification", () => {
	it("recognises audio and video extensions case-insensitively", () => {
		expect(fileExtension("Meeting.MP4")).toBe("mp4");
		expect(fileExtension("no-extension")).toBe("");
		expect(isVideoFile("clip.MKV")).toBe(true);
		expect(isVideoFile("clip.mov")).toBe(true);
		expect(isVideoFile("voice.ogg")).toBe(false);
		expect(VIDEO_FILE_EXTENSIONS).toContain("mp4");
		expect(AUDIO_FILE_EXTENSIONS).toContain("mp3");
		expect(MEDIA_FILE_EXTENSIONS).toEqual(expect.arrayContaining(["mp4", "mkv", "wav", "mp3"]));
	});

	it("reads WAV as audio and labels the path", async () => {
		const wav = encodeWav16(new Float32Array([0, 0.25, -0.25, 0.5]), 16000);
		const decoded = await decodeAudioFile(wav, "sample.wav", 5);
		expect(decoded.kind).toBe("audio");
		expect(decoded.path).toBe("wav");
		expect(decoded.sampleRate).toBe(16000);
		expect(decoded.durationSeconds).toBeCloseTo(4 / 16000, 6);
	});

	it("rejects unknown extensions with a clear message", async () => {
		const bytes = new TextEncoder().encode("this is definitely not audio").buffer;
		await expect(decodeAudioFile(bytes, "notes.txt", 5)).rejects.toMatchObject({ code: "unsupported" });
		await expect(decodeAudioFile(bytes, "notes.txt", 5)).rejects.toThrow(/does not look like an audio or video file/);
	});

	it("rejects empty files", async () => {
		await expect(decodeAudioFile(new ArrayBuffer(4), "empty.mp4", 5)).rejects.toMatchObject({ code: "empty" });
	});
});
