/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { css, html, LitElement } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { throttle } from '../utils/throttle';

import './PromptController';
import './PlayPauseButton';
import type { PlaybackState, Prompt } from '../types';
import { MidiDispatcher } from '../utils/MidiDispatcher';

/** The grid of prompt inputs. */
@customElement('prompt-dj-midi')
// FIX: Added 'extends LitElement' to correctly define this class as a custom element.
export class PromptDjMidi extends LitElement {
  static override styles = css`
    :host {
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
      box-sizing: border-box;
      position: relative;
    }
    #background {
      will-change: background-image;
      position: absolute;
      height: 100%;
      width: 100%;
      z-index: -1;
      background: #111;
    }
    #grid {
      width: 80vmin;
      height: 80vmin;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 2.5vmin;
      margin-top: 8vmin;
    }
    prompt-controller {
      width: 100%;
    }
    play-pause-button {
      position: relative;
      width: 15vmin;
    }
    #buttons {
      position: absolute;
      top: 0;
      left: 0;
      padding: 5px;
      display: flex;
      gap: 5px;
    }
    #controls {
      position: absolute;
      top: 0;
      right: 0;
      padding: 5px;
      display: flex;
      gap: 10px;
      align-items: center;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .control-group {
      display: flex;
      gap: 5px;
      align-items: center;
    }
    .recording-status {
      color: #fff;
      font-family: monospace;
    }
    label {
      color: #fff;
      font-weight: 500;
    }
    button,
    select {
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      color: #fff;
      background: #0002;
      -webkit-font-smoothing: antialiased;
      border: 1.5px solid #fff;
      border-radius: 4px;
      user-select: none;
      padding: 3px 6px;
      &.active {
        background-color: #fff;
        color: #000;
      }
      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    }
    select {
      background: #0006;
      color: #fff;
      border: 1.5px solid #fff;
      outline: none;
    }
    #buttons select {
      padding: 3px;
    }

    /* Preset Modal Styles */
    .preset-modal-overlay {
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0,0,0,0.8);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
        backdrop-filter: blur(5px);
    }
    .preset-modal-content {
        background: #282828;
        padding: 2em;
        border-radius: 8px;
        color: #fff;
        width: min(500px, 90vw);
        display: flex;
        flex-direction: column;
        gap: 1em;
        border: 1px solid #444;
    }
    .preset-modal-content h2 {
      margin: 0 0 1em;
      text-align: center;
    }
    .preset-modal-content ul {
      list-style: none;
      padding: 0;
      margin: 0;
      max-height: 40vh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.5em;
    }
    .preset-modal-content li {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0.5em;
      background: #333;
      border-radius: 4px;
    }
    .preset-modal-content li span {
      cursor: pointer;
      flex-grow: 1;
    }
    .preset-modal-content li span:hover {
      text-decoration: underline;
    }
    .preset-modal-content .delete-preset-btn {
        background: #800;
        border: 1px solid #a00;
        padding: 2px 8px;
        font-size: 0.8em;
    }
    .preset-modal-content .save-form {
        display: flex;
        gap: 0.5em;
        margin-top: 1em;
    }
    .preset-modal-content input[type="text"] {
        flex-grow: 1;
        background: #111;
        border: 1px solid #555;
        color: #fff;
        padding: 0.5em;
        border-radius: 4px;
        outline: none;
    }
    .preset-modal-content .modal-actions {
      display: flex;
      justify-content: flex-end;
      margin-top: 1em;
    }
  `;

  private prompts: Map<string, Prompt>;
  private midiDispatcher: MidiDispatcher;
  private readonly moods = ['None', 'Lofi Chillhop', 'Cinematic Action', 'Upbeat Pop', 'Ambient Focus', 'Epic Orchestral', 'Acoustic Folk'];
  private recordingInterval: number | null = null;
  private db: IDBDatabase | null = null;
  private readonly DB_NAME = 'PromptDjPresetsDB';
  private readonly STORE_NAME = 'presets';

  @property({ type: Boolean }) private showMidi = false;
  @property({ type: String }) public playbackState: PlaybackState = 'stopped';
  @property({ type: Boolean }) public isRecording = false;

  @state() public audioLevel = 0;
  @state() private midiInputIds: string[] = [];
  @state() private activeMidiInputId: string | null = null;
  @state() private presetNames: string[] = [];
  @state() private recordingDuration = 0;
  @state() private showPresetModal = false;

  @property({ type: Object })
  private filteredPrompts = new Set<string>();

  constructor(
    initialPrompts: Map<string, Prompt>,
  ) {
    super();
    this.prompts = initialPrompts;
    this.midiDispatcher = new MidiDispatcher();
  }

  override connectedCallback() {
    super.connectedCallback();
    this.initDB();
  }

  override updated(changedProperties: Map<string, unknown>) {
    if (changedProperties.has('isRecording')) {
      if (this.isRecording) {
        this.recordingDuration = 0;
        if (this.recordingInterval) clearInterval(this.recordingInterval);
        this.recordingInterval = window.setInterval(() => {
          this.recordingDuration++;
        }, 1000);
      } else {
        if (this.recordingInterval) {
          clearInterval(this.recordingInterval);
          this.recordingInterval = null;
        }
      }
    }
  }

  private formatDuration(seconds: number) {
    const min = Math.floor(seconds / 60).toString().padStart(2, '0');
    const sec = (seconds % 60).toString().padStart(2, '0');
    return `${min}:${sec}`;
  }

  private handlePromptChanged(e: CustomEvent<Prompt>) {
    const { promptId, text, weight, cc } = e.detail;
    const prompt = this.prompts.get(promptId);

    if (!prompt) {
      console.error('prompt not found', promptId);
      return;
    }

    prompt.text = text;
    prompt.weight = weight;
    prompt.cc = cc;

    const newPrompts = new Map(this.prompts);
    newPrompts.set(promptId, prompt);

    this.prompts = newPrompts;
    this.requestUpdate();

    this.dispatchEvent(
      new CustomEvent('prompts-changed', { detail: this.prompts }),
    );
  }

  /** Generates radial gradients for each prompt based on weight and color. */
  private readonly makeBackground = throttle(
    () => {
      const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

      const MAX_WEIGHT = 0.5;
      const MAX_ALPHA = 0.6;

      const bg: string[] = [];

      [...this.prompts.values()].forEach((p, i) => {
        const alphaPct = clamp01(p.weight / MAX_WEIGHT) * MAX_ALPHA;
        const alpha = Math.round(alphaPct * 0xff)
          .toString(16)
          .padStart(2, '0');

        const stop = p.weight / 2;
        const x = (i % 4) / 3;
        const y = Math.floor(i / 4) / 3;
        const s = `radial-gradient(circle at ${x * 100}% ${y * 100}%, ${p.color}${alpha} 0px, ${p.color}00 ${stop * 100}%)`;

        bg.push(s);
      });

      return bg.join(', ');
    },
    30, // don't re-render more than once every XXms
  );

  private toggleShowMidi() {
    return this.setShowMidi(!this.showMidi);
  }

  public async setShowMidi(show: boolean) {
    this.showMidi = show;
    if (!this.showMidi) return;
    try {
      const inputIds = await this.midiDispatcher.getMidiAccess();
      this.midiInputIds = inputIds;
      this.activeMidiInputId = this.midiDispatcher.activeMidiInputId;
    } catch (e: any) {
      this.showMidi = false;
      this.dispatchEvent(new CustomEvent('error', {detail: e.message}));
    }
  }

  private handleMidiInputChange(event: Event) {
    const selectElement = event.target as HTMLSelectElement;
    const newMidiId = selectElement.value;
    this.activeMidiInputId = newMidiId;
    this.midiDispatcher.activeMidiInputId = newMidiId;
  }

  private playPause() {
    this.dispatchEvent(new CustomEvent('play-pause'));
  }

  public addFilteredPrompt(prompt: string) {
    this.filteredPrompts.add(prompt);
    this.requestUpdate('filteredPrompts');
  }

  private handleMoodChange(e: Event) {
    const mood = (e.target as HTMLSelectElement).value;
    this.dispatchEvent(new CustomEvent('mood-changed', { detail: mood }));
  }

  private startRecording() {
    this.dispatchEvent(new CustomEvent('start-recording'));
  }

  private stopRecording() {
    this.dispatchEvent(new CustomEvent('stop-recording'));
  }

  // --- New Preset Management using IndexedDB ---

  private async initDB() {
    const request = indexedDB.open(this.DB_NAME, 1);
    request.onerror = () => {
        this.dispatchEvent(new CustomEvent('error', { detail: 'Error opening preset database.'}));
    };
    request.onsuccess = () => {
        this.db = request.result;
        this.listPresets();
    };
    request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        db.createObjectStore(this.STORE_NAME, { keyPath: 'name' });
    };
  }

  private async listPresets() {
      if (!this.db) return;
      const transaction = this.db.transaction(this.STORE_NAME, 'readonly');
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.getAllKeys();
      request.onerror = () => {
          this.dispatchEvent(new CustomEvent('error', { detail: 'Could not load preset list.'}));
      };
      request.onsuccess = () => {
          this.presetNames = request.result.map(key => String(key)).sort();
      };
  }

  private savePreset(name: string) {
      if (!this.db) return;
      if (!name || !name.trim()) {
          this.dispatchEvent(new CustomEvent('error', { detail: 'Preset name cannot be empty.'}));
          return;
      }
      const transaction = this.db.transaction(this.STORE_NAME, 'readwrite');
      const store = transaction.objectStore(this.STORE_NAME);
      const presetData = {
          name: name.trim(),
          prompts: Array.from(this.prompts.values()),
      };
      const request = store.put(presetData);
      request.onsuccess = () => {
          this.dispatchEvent(new CustomEvent('success', { detail: `Preset "${name}" saved.` }));
          this.listPresets();
      };
      request.onerror = () => {
          this.dispatchEvent(new CustomEvent('error', { detail: `Failed to save preset "${name}".` }));
      };
  }

  private loadPreset(name: string) {
      if (!this.db) return;
      const transaction = this.db.transaction(this.STORE_NAME, 'readonly');
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.get(name);
      request.onsuccess = () => {
          const preset = request.result;
          if (preset && preset.prompts) {
              const newPrompts = new Map<string, Prompt>();
              for (const prompt of preset.prompts) {
                  newPrompts.set(prompt.promptId, prompt);
              }
              this.prompts = newPrompts;
              this.dispatchEvent(new CustomEvent('prompts-changed', { detail: this.prompts }));
              this.requestUpdate();
              this.dispatchEvent(new CustomEvent('success', { detail: `Preset "${name}" loaded.`}));
          }
      };
      request.onerror = () => {
          this.dispatchEvent(new CustomEvent('error', { detail: `Failed to load preset "${name}".` }));
      }
  }

  private deletePreset(name: string) {
      if (!this.db) return;
      if (!confirm(`Are you sure you want to delete preset "${name}"?`)) return;
      const transaction = this.db.transaction(this.STORE_NAME, 'readwrite');
      const store = transaction.objectStore(this.STORE_NAME);
      const request = store.delete(name);
      request.onsuccess = () => {
          this.dispatchEvent(new CustomEvent('success', { detail: `Preset "${name}" deleted.` }));
          this.listPresets();
      };
      request.onerror = () => {
          this.dispatchEvent(new CustomEvent('error', { detail: `Failed to delete preset "${name}".` }));
      };
  }

  private renderPresetModal() {
    const handleSave = (e: Event) => {
        e.preventDefault();
        const input = this.shadowRoot?.querySelector('#preset-name-input') as HTMLInputElement;
        if (input && input.value) {
            this.savePreset(input.value);
            input.value = '';
        }
    };

    return html`
        <div class="preset-modal-overlay" @click=${(e: Event) => { if (e.target === e.currentTarget) this.showPresetModal = false; }}>
            <div class="preset-modal-content">
                <h2>Presets</h2>
                <ul>
                    ${this.presetNames.length > 0 ? this.presetNames.map(name => html`
                        <li>
                            <span @click=${() => { this.loadPreset(name); this.showPresetModal = false; }}>${name}</span>
                            <button class="delete-preset-btn" @click=${() => this.deletePreset(name)}>✕</button>
                        </li>
                    `) : html`<p>No presets saved yet.</p>`}
                </ul>
                <form class="save-form" @submit=${handleSave}>
                    <input id="preset-name-input" type="text" placeholder="New preset name" required />
                    <button type="submit">Save Current</button>
                </form>
                <div class="modal-actions">
                  <button @click=${() => this.showPresetModal = false}>Close</button>
                </div>
            </div>
        </div>
    `;
  }

  override render() {
    const bg = styleMap({
      backgroundImage: this.makeBackground(),
    });
    return html`<div id="background" style=${bg}></div>
      <div id="buttons">
        <button
          @click=${this.toggleShowMidi}
          class=${this.showMidi ? 'active' : ''}
          >MIDI</button
        >
        <select
          @change=${this.handleMidiInputChange}
          .value=${this.activeMidiInputId || ''}
          style=${this.showMidi ? '' : 'visibility: hidden'}>
          ${this.midiInputIds.length > 0
        ? this.midiInputIds.map(
          (id) =>
            html`<option value=${id}>
                    ${this.midiDispatcher.getDeviceName(id)}
                  </option>`,
        )
        : html`<option value="">No devices found</option>`}
        </select>
      </div>
       <div id="controls">
        <div class="control-group">
            <label for="mood-select">Mood:</label>
            <select id="mood-select" @change=${this.handleMoodChange}>
                ${this.moods.map(mood => html`<option value=${mood}>${mood}</option>`)}
            </select>
        </div>
        <div class="control-group">
          <button @click=${this.startRecording} ?hidden=${this.isRecording} ?disabled=${this.playbackState !== 'playing'}>
            Start Recording
          </button>
          <button @click=${this.stopRecording} ?hidden=${!this.isRecording}>
            Stop Recording
          </button>
          <span class="recording-status" ?hidden=${!this.isRecording}>
            ${this.formatDuration(this.recordingDuration)}
          </span>
        </div>
        <div class="control-group">
            <button @click=${() => this.showPresetModal = true}>Presets</button>
        </div>
      </div>
      <div id="grid">${this.renderPrompts()}</div>
      <play-pause-button .playbackState=${this.playbackState} @click=${this.playPause}></play-pause-button>
      ${this.showPresetModal ? this.renderPresetModal() : ''}
      `;
  }

  private renderPrompts() {
    return [...this.prompts.values()].map((prompt) => {
      return html`<prompt-controller
        promptId=${prompt.promptId}
        ?filtered=${this.filteredPrompts.has(prompt.text)}
        cc=${prompt.cc}
        text=${prompt.text}
        weight=${prompt.weight}
        color=${prompt.color}
        .midiDispatcher=${this.midiDispatcher}
        .showCC=${this.showMidi}
        audioLevel=${this.audioLevel}
        @prompt-changed=${this.handlePromptChanged}>
      </prompt-controller>`;
    });
  }
}