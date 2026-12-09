import { Extension } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { makeMentionPluginState } from './makeMentionPluginState';
import { mentionPluginKey } from './mentionPluginKey';
import { removeChangedMentions } from './removeChangedMentions';
import { removeMentionMarksIfSpansResized } from './removeMentionMarksIfSpansResized';
import { stripPartialMentionMarks } from './stripPartialMentionMarks';
import type { MentionPluginOptions, TriggerState } from './types';

export type { MentionPluginOptions, TriggerState } from './types';
export { mentionPluginKey } from './mentionPluginKey';
export { setMention } from './setMention';
export { startMention } from './startMention';
export { useMentionEvents } from './useMentionEvents';

export const MentionPlugin = Extension.create<MentionPluginOptions>({
  name: 'mentionTrigger',
  addOptions() {
    return {
      getIndicators: () => {
        throw new Error(
          'MentionPlugin.configure({ getIndicators }) is required'
        );
      },
      getRemoveInvalidMentionContent: () => false,
    };
  },
  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin<TriggerState>({
        key: mentionPluginKey,
        props: {
          transformPasted(slice: Slice): Slice {
            return new Slice(
              stripPartialMentionMarks(
                slice.content,
                options.getRemoveInvalidMentionContent()
              ),
              slice.openStart,
              slice.openEnd
            );
          },
        },
        state: makeMentionPluginState(this.options.getIndicators),
        appendTransaction: (transactions, oldState, newState) =>
          (options.getRemoveInvalidMentionContent()
            ? removeChangedMentions
            : removeMentionMarksIfSpansResized)(
            transactions,
            oldState,
            newState
          ),
      }),
    ];
  },
});
