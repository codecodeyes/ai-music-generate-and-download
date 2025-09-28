/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/
import { css, html, LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { classMap } from 'lit/directives/class-map.js';

@customElement('toast-message')
// FIX: Added 'extends LitElement' to correctly define this class as a custom element.
export class ToastMessage extends LitElement {
  static override styles = css`
    .toast {
      line-height: 1.6;
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%);
      background-color: #000;
      color: white;
      padding: 15px;
      border-radius: 5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 15px;
      width: min(450px, 80vw);
      transition: transform 0.5s cubic-bezier(0.19, 1, 0.22, 1);
      border: 2px solid #fff;
      box-shadow: 0 0 10px 0 rgba(0, 0, 0, 0.5);
      text-wrap: pretty;
      z-index: 2000;
    }
    .close-btn {
      border-radius: 100px;
      aspect-ratio: 1;
      border: none;
      color: #000;
      cursor: pointer;
      background: #ccc;
      padding: 0;
      width: 24px;
      height: 24px;
      line-height: 24px;
    }
    .download-btn {
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      color: #000;
      background: #fff;
      -webkit-font-smoothing: antialiased;
      border: 1.5px solid #fff;
      border-radius: 4px;
      user-select: none;
      padding: 3px 6px;
      text-decoration: none;
    }
    .toast:not(.showing) {
      transition-duration: 1s;
      transform: translate(-50%, -200%);
    }
  `;

  @property({ type: String }) message = '';
  @property({ type: String }) downloadUrl = '';
  @property({ type: String }) downloadFilename = '';
  @property({ type: Boolean }) showing = false;

  override render() {
    return html`<div class=${classMap({ showing: this.showing, toast: true })}>
      <div class="message">${this.message}</div>
      ${this.downloadUrl
        ? html`<a
            class="download-btn"
            href=${this.downloadUrl}
            download=${this.downloadFilename}
            @click=${() => setTimeout(() => this.hide(), 500)}
            >Download</a
          >`
        : ''}
      <button class="close-btn" @click=${this.hide}>✕</button>
    </div>`;
  }

  show({ message, downloadUrl = '', downloadFilename = '' }: {
    message: string;
    downloadUrl?: string;
    downloadFilename?: string;
  }) {
    this.message = message;
    this.downloadUrl = downloadUrl;
    this.downloadFilename = downloadFilename;
    this.showing = true;

    // Auto-hide non-downloadable toasts
    if (!this.downloadUrl) {
        setTimeout(() => this.hide(), 5000);
    }
  }

  hide() {
    this.showing = false;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'toast-message': ToastMessage
  }
}