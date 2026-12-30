/**
 * Audio input enumeration for microphone selection and system-audio loopback capture.
 *
 * PulseAudio / PipeWire / ALSA loopback devices appear as ordinary `audioinput` devices (for example
 * "Monitor of Built-in Audio Analog Stereo" or "Stereo Mix"). Capturing one of those gives us all playback audio
 * without a screen-share dialog. Labels are only populated after the host grants microphone permission, so the
 * settings and panel call this on demand and degrade to "Microphone 1", "Microphone 2", … when labels are hidden.
 */
export interface AudioInputDevice {
	deviceId: string;
	label: string;
	/** Looks like a loopback / monitor device that carries system playback. */
	isMonitor: boolean;
}

const MONITOR_RE = /monitor|loopback|stereo\s*mix|what\s*u\s*hear|wave\s*out\s*mix|output\s*capture/i;

export function isMonitorLabel(label: string): boolean {
	return MONITOR_RE.test(label);
}

export async function listAudioInputs(): Promise<AudioInputDevice[]> {
	const md = typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
	if (!md || typeof md.enumerateDevices !== "function") return [];
	let devices: MediaDeviceInfo[] = [];
	try {
		devices = await md.enumerateDevices();
	} catch {
		return [];
	}
	const inputs = devices.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default");
	return inputs.map((d, i) => {
		const label = d.label || `Microphone ${i + 1}`;
		return { deviceId: d.deviceId, label, isMonitor: isMonitorLabel(label) };
	});
}
