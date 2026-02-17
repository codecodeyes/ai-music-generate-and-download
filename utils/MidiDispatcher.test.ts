import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import { MidiDispatcher } from './MidiDispatcher.ts';

describe('MidiDispatcher', () => {
  let dispatcher: MidiDispatcher;
  const originalNavigator = global.navigator;

  beforeEach(() => {
    dispatcher = new MidiDispatcher();
  });

  afterEach(() => {
    Object.defineProperty(global, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true
    });
  });

  const mockNavigator = (mock: any) => {
    Object.defineProperty(global, 'navigator', {
      value: mock,
      configurable: true,
      writable: true
    });
  };

  test('getMidiAccess throws error if Web MIDI API is not supported', async () => {
    mockNavigator({});

    await assert.rejects(
      dispatcher.getMidiAccess(),
      {
        message: 'Your browser does not support the Web MIDI API. For a list of compatible browsers, see https://caniuse.com/midi'
      }
    );
  });

  test('getMidiAccess throws error if MIDI access is denied', async () => {
    mockNavigator({
      requestMIDIAccess: async () => {
        throw new Error('Permission denied');
      }
    });

    await assert.rejects(
      dispatcher.getMidiAccess(),
      {
        message: 'Permission denied'
      }
    );
  });

  test('getMidiAccess throws error if access is null', async () => {
    mockNavigator({
      requestMIDIAccess: async () => null
    });

    await assert.rejects(
      dispatcher.getMidiAccess(),
      {
        message: 'Unable to acquire MIDI access.'
      }
    );
  });

  test('getMidiAccess returns input IDs on success', async () => {
    const mockInput = {
      id: 'input-1',
      name: 'Mock Input 1',
      onmidimessage: null
    };
    const mockInputs = {
      keys: () => ['input-1'][Symbol.iterator](),
      values: () => [mockInput][Symbol.iterator](),
      get: (id: string) => id === 'input-1' ? mockInput : undefined
    };

    const mockAccess = {
      inputs: mockInputs
    };

    mockNavigator({
      requestMIDIAccess: async () => mockAccess
    });

    const inputIds = await dispatcher.getMidiAccess();
    assert.deepStrictEqual(inputIds, ['input-1']);
    assert.strictEqual(dispatcher.activeMidiInputId, 'input-1');
  });

  test('getDeviceName returns correct name', async () => {
    const mockInput = {
      id: 'input-1',
      name: 'Mock Input 1',
      onmidimessage: null
    };
    const mockInputs = {
      keys: () => ['input-1'][Symbol.iterator](),
      values: () => [mockInput][Symbol.iterator](),
      get: (id: string) => id === 'input-1' ? mockInput : undefined
    };

    const mockAccess = {
      inputs: mockInputs
    };

    mockNavigator({
      requestMIDIAccess: async () => mockAccess
    });

    await dispatcher.getMidiAccess();
    assert.strictEqual(dispatcher.getDeviceName('input-1'), 'Mock Input 1');
    assert.strictEqual(dispatcher.getDeviceName('non-existent'), null);
  });
});
