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
// FIX: The class should extend LitElement to be a valid custom element.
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
  `;

  private prompts: Map<string, Prompt>;
  private midiDispatcher: MidiDispatcher;
  private readonly moods = ['None', 'Uplifting', 'Melancholic', 'Energetic', 'Ambient', 'Funky'];

  @property({ type: Boolean }) private showMidi = false;
  @property({ type: String }) public playbackState: PlaybackState = 'stopped';
  @property({ type: Boolean }) public isRecording = false;

  @state() public audioLevel = 0;
  @state() private midiInputIds: string[] = [];
  @state() private activeMidiInputId: string | null = null;
  @state() private presetNames: string[] = [];
  @state() private selectedPreset = '';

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
    this.loadPresets();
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
    this.filteredPrompts = new Set([...this.filteredPrompts, prompt]);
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

  private getPresets(): Record<string, Prompt[]> {
    try {
      const presets = localStorage.getItem('prompt-dj-presets');
      return presets ? JSON.parse(presets) : {};
    } catch (e) {
      console.error('Could not access presets from localStorage', e);
      return {};
    }
  }

  private loadPresets() {
    const presets = this.getPresets();
    this.presetNames = Object.keys(presets);
  }

  private savePreset() {
    const name = prompt('Enter a name for the preset:');
    if (!name) return;
    const presets = this.getPresets();
    presets[name] = Array.from(this.prompts.values());
    try {
      localStorage.setItem('prompt-dj-presets', JSON.stringify(presets));
      this.loadPresets();
      this.selectedPreset = name;
      this.dispatchEvent(new CustomEvent('success', { detail: `Preset "${name}" saved.` }));
    } catch (e) {
      console.error('Could not save presets to localStorage', e);
      this.dispatchEvent(new CustomEvent('error', { detail: 'Could not save preset.' }));
    }
  }

  private handlePresetChange(e: Event) {
    const name = (e.target as HTMLSelectElement).value;
    this.selectedPreset = name;
    if (!name) return;

    const presets = this.getPresets();
    const presetPrompts = presets[name];
    if (presetPrompts) {
        const newPrompts = new Map<string, Prompt>();
        for (const prompt of presetPrompts) {
            newPrompts.set(prompt.promptId, prompt);
        }
        this.prompts = newPrompts;

        this.dispatchEvent(
            new CustomEvent('prompts-changed', { detail: this.prompts }),
        );
        this.requestUpdate();
    }
  }

  private deletePreset() {
    const name = this.selectedPreset;
    if (!name || !confirm(`Are you sure you want to delete preset "${name}"?`)) return;

    const presets = this.getPresets();
    delete presets[name];
    localStorage.setItem('prompt-dj-presets', JSON.stringify(presets));
    this.loadPresets();
    this.selectedPreset = '';
    this.dispatchEvent(new CustomEvent('success', { detail: `Preset "${name}" deleted.` }));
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
        </div>
        <div class="control-group">
            <button @click=${this.savePreset}>Save</button>
            <select @change=${this.handlePresetChange} .value=${this.selectedPreset}>
                <option value="">Load Preset</option>
                ${this.presetNames.map(name => html`<option value=${name}>${name}</option>`)}
            </select>
            <button @click=${this.deletePreset} ?disabled=${!this.selectedPreset}>Delete</button>
        </div>
      </div>
      <div id="grid">${this.renderPrompts()}</div>
      <play-pause-button .playbackState=${this.playbackState} @click=${this.playPause}></play-pause-button>`;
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
