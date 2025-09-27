/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import type { PlaybackState, Prompt } from '../types';
import type { AudioChunk, GoogleGenAI, LiveMusicFilteredPrompt, LiveMusicServerMessage, LiveMusicSession } from '@google/genai';
import { decode, decodeAudioData } from './audio';
import { throttle } from './throttle';
import { Mp3Encoder } from 'https://esm.sh/lamejs';

export class LiveMusicHelper extends EventTarget {

  private ai: GoogleGenAI;
  private model: string;

  private session: LiveMusicSession | null = null;
  private sessionPromise: Promise<LiveMusicSession> | null = null;

  private connectionError = true;

  private filteredPrompts = new Set<string>();
  private nextStartTime = 0;
  private bufferTime = 2;

  public readonly audioContext: AudioContext;
  public extraDestination: AudioNode | null = null;

  private outputNode: GainNode;
  private playbackState: PlaybackState = 'stopped';

  private prompts: Map<string, Prompt>;
  private mood: string | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  public isRecording = false;
  private mediaStreamDestination: MediaStreamAudioDestinationNode | null = null;

  constructor(ai: GoogleGenAI, model: string) {
    super();
    this.ai = ai;
    this.model = model;
    this.prompts = new Map();
    this.audioContext = new AudioContext({ sampleRate: 48000 });
    this.outputNode = this.audioContext.createGain();
  }

  private getSession(): Promise<LiveMusicSession> {
    if (!this.sessionPromise) this.sessionPromise = this.connect();
    return this.sessionPromise;
  }

  private async connect(): Promise<LiveMusicSession> {
    this.sessionPromise = this.ai.live.music.connect({
      model: this.model,
      callbacks: {
        onmessage: async (e: LiveMusicServerMessage) => {
          if (e.setupComplete) {
            this.connectionError = false;
          }
          if (e.filteredPrompt) {
            this.filteredPrompts = new Set([...this.filteredPrompts, e.filteredPrompt.text!])
            this.dispatchEvent(new CustomEvent<LiveMusicFilteredPrompt>('filtered-prompt', { detail: e.filteredPrompt }));
          }
          if (e.serverContent?.audioChunks) {
            await this.processAudioChunks(e.serverContent.audioChunks);
          }
        },
        onerror: () => {
          this.connectionError = true;
          this.stop();
          this.dispatchEvent(new CustomEvent('error', { detail: 'Connection error, please restart audio.' }));
        },
        onclose: () => {
          this.connectionError = true;
          this.stop();
          this.dispatchEvent(new CustomEvent('error', { detail: 'Connection error, please restart audio.' }));
        },
      },
    });
    return this.sessionPromise;
  }

  private setPlaybackState(state: PlaybackState) {
    this.playbackState = state;
    this.dispatchEvent(new CustomEvent('playback-state-changed', { detail: state }));
  }

  private async processAudioChunks(audioChunks: AudioChunk[]) {
    if (this.playbackState === 'paused' || this.playbackState === 'stopped') return;
    const audioBuffer = await decodeAudioData(
      decode(audioChunks[0].data!),
      this.audioContext,
      48000,
      2,
    );
    const source = this.audioContext.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.outputNode);
    if (this.nextStartTime === 0) {
      this.nextStartTime = this.audioContext.currentTime + this.bufferTime;
      setTimeout(() => {
        this.setPlaybackState('playing');
      }, this.bufferTime * 1000);
    }
    if (this.nextStartTime < this.audioContext.currentTime) {
      this.setPlaybackState('loading');
      this.nextStartTime = 0;
      return;
    }
    source.start(this.nextStartTime);
    this.nextStartTime += audioBuffer.duration;
  }

  public setMood(mood: string | null) {
    this.mood = mood;
    this.setWeightedPrompts(this.prompts);
  }

  public readonly setWeightedPrompts = throttle(async (prompts: Map<string, Prompt>) => {
    this.prompts = prompts;

    const activeUserPrompts = Array.from(this.prompts.values())
      .filter((p) => !this.filteredPrompts.has(p.text) && p.weight > 0);

    const promptsToSend = [...activeUserPrompts];
    if (this.mood && this.mood !== 'None') {
        promptsToSend.push({
            promptId: 'mood-prompt', text: this.mood, weight: 1.0, cc: -1, color: '#fff'
        });
    }

    if (promptsToSend.length === 0) {
      this.dispatchEvent(new CustomEvent('error', { detail: 'There needs to be one active prompt to play.' }));
      this.pause();
      return;
    }

    if (!this.session) return;

    try {
      await this.session.setWeightedPrompts({
        weightedPrompts: promptsToSend,
      });
    } catch (e: any) {
      this.dispatchEvent(new CustomEvent('error', { detail: e.message }));
      this.pause();
    }
  }, 200);

  public async play() {
    this.setPlaybackState('loading');
    this.session = await this.getSession();
    await this.setWeightedPrompts(this.prompts);
    this.audioContext.resume();
    this.session.play();
    this.outputNode.connect(this.audioContext.destination);
    if (this.extraDestination) this.outputNode.connect(this.extraDestination);
    this.outputNode.gain.setValueAtTime(0, this.audioContext.currentTime);
    this.outputNode.gain.linearRampToValueAtTime(1, this.audioContext.currentTime + 0.1);
  }

  public pause() {
    if (this.session) this.session.pause();
    this.setPlaybackState('paused');
    this.outputNode.gain.setValueAtTime(1, this.audioContext.currentTime);
    this.outputNode.gain.linearRampToValueAtTime(0, this.audioContext.currentTime + 0.1);
    this.nextStartTime = 0;
    this.outputNode = this.audioContext.createGain();
  }

  public stop() {
    if (this.session) this.session.stop();
    this.setPlaybackState('stopped');
    this.outputNode.gain.setValueAtTime(0, this.audioContext.currentTime);
    this.outputNode.gain.linearRampToValueAtTime(1, this.audioContext.currentTime + 0.1);
    this.nextStartTime = 0;
    this.session = null;
    this.sessionPromise = null;
  }

  public async playPause() {
    switch (this.playbackState) {
      case 'playing':
        return this.pause();
      case 'paused':
      case 'stopped':
        return this.play();
      case 'loading':
        return this.stop();
    }
  }

  public startRecording() {
    if (this.isRecording) {
        this.dispatchEvent(new CustomEvent('error', { detail: 'Already recording.'}));
        return;
    }
    if (this.playbackState !== 'playing') {
        this.dispatchEvent(new CustomEvent('error', { detail: 'Can only record while playing.'}));
        return;
    }

    this.isRecording = true;
    this.dispatchEvent(new CustomEvent('recording-state-changed', { detail: true }));

    this.mediaStreamDestination = this.audioContext.createMediaStreamDestination();
    this.outputNode.connect(this.mediaStreamDestination);

    this.mediaRecorder = new MediaRecorder(this.mediaStreamDestination.stream);
    this.recordedChunks = [];

    this.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
            this.recordedChunks.push(event.data);
        }
    };

    this.mediaRecorder.onstop = async () => {
        try {
            const recordedBlob = new Blob(this.recordedChunks, { type: this.recordedChunks[0]?.type });
            const arrayBuffer = await recordedBlob.arrayBuffer();
            const audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer);

            const numChannels = audioBuffer.numberOfChannels;
            const sampleRate = audioBuffer.sampleRate;
            const pcmLeft = audioBuffer.getChannelData(0);

            let interleaved: Int16Array;
            if (numChannels === 2) {
                const pcmRight = audioBuffer.getChannelData(1);
                interleaved = new Int16Array(pcmLeft.length + pcmRight.length);
                for (let i = 0; i < pcmLeft.length; i++) {
                    interleaved[i * 2] = pcmLeft[i] * 32767;
                    interleaved[i * 2 + 1] = pcmRight[i] * 32767;
                }
            } else { // mono
                interleaved = new Int16Array(pcmLeft.length);
                for (let i = 0; i < pcmLeft.length; i++) {
                    interleaved[i] = pcmLeft[i] * 32767;
                }
            }

            const encoder = new Mp3Encoder(numChannels, sampleRate, 128); // 128kbps
            const mp3Data = [];
            const sampleBlockSize = 1152;
            for (let i = 0; i < interleaved.length; i += sampleBlockSize * numChannels) {
                const sampleChunk = interleaved.subarray(i, i + sampleBlockSize * numChannels);
                const mp3buf = encoder.encodeBuffer(sampleChunk);
                if (mp3buf.length > 0) {
                    mp3Data.push(mp3buf);
                }
            }
            const mp3buf = encoder.flush();
            if (mp3buf.length > 0) {
                mp3Data.push(mp3buf);
            }

            const blob = new Blob(mp3Data, { type: 'audio/mpeg' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.style.display = 'none';
            a.href = url;
            a.download = `prompt-dj-mix-${new Date().toISOString()}.mp3`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            a.remove();
            this.dispatchEvent(new CustomEvent('success', { detail: 'MP3 download finished.' }));
        } catch (e: any) {
            this.dispatchEvent(new CustomEvent('error', { detail: `Failed to encode MP3: ${e.message}` }));
        } finally {
            this.isRecording = false;
            this.dispatchEvent(new CustomEvent('recording-state-changed', { detail: false }));
            if (this.mediaStreamDestination) {
                this.outputNode.disconnect(this.mediaStreamDestination);
                this.mediaStreamDestination = null;
            }
        }
    };

    this.mediaRecorder.start();
  }

  public stopRecording() {
      if (this.mediaRecorder?.state === 'recording') {
          this.mediaRecorder.stop();
          this.dispatchEvent(new CustomEvent('success', { detail: 'Recording stopped. Encoding MP3...' }));
      }
  }

}