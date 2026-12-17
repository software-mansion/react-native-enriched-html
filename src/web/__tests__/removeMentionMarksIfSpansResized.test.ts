import { Schema } from '@tiptap/pm/model';
import { history, redo, undo } from '@tiptap/pm/history';
import {
  type Command,
  EditorState,
  Plugin,
  type Transaction,
} from '@tiptap/pm/state';
import { removeChangedMentions } from '../pmPlugins/MentionPlugin/removeChangedMentions';
import { removeMentionMarksIfSpansResized } from '../pmPlugins/MentionPlugin/removeMentionMarksIfSpansResized';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*' },
    text: {},
  },
  marks: {
    mention: { attrs: { text: {} }, inclusive: false },
    bold: {},
  },
});

const mention = (text: string, mentionText = text) =>
  schema.text(text, [schema.marks.mention!.create({ text: mentionText })]);

// "Hi @Jane and @John " with both names as mentions
function initialState() {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, [
      schema.text('Hi '),
      mention('@Jane'),
      schema.text(' and '),
      mention('@John'),
      schema.text(' '),
    ]),
  ]);
  return EditorState.create({ doc });
}

function run(
  edit: (state: EditorState) => Transaction,
  removeContent: boolean
) {
  const oldState = initialState();
  const tr = edit(oldState);
  const newState = oldState.apply(tr);
  const plugin = removeContent
    ? removeChangedMentions
    : removeMentionMarksIfSpansResized;
  const fix = plugin([tr], oldState, newState);
  const finalState = fix ? newState.apply(fix) : newState;
  return { fix, doc: finalState.doc };
}

const mentionTexts = (doc: EditorState['doc']) => {
  const texts: string[] = [];
  doc.descendants((node) => {
    if (node.isText && schema.marks.mention!.isInSet(node.marks)) {
      texts.push(node.text!);
    }
  });
  return texts;
};

// positions: paragraph starts at 1, so "@Jane" covers 4..9 and "@John" 14..19
const typeInsideJane = (state: EditorState) => state.tr.insertText('x', 6);

describe('removeMentionMarksIfSpansResized', () => {
  test('keeps the text and drops the mark by default', () => {
    const { doc } = run(typeInsideJane, false);

    expect(doc.textContent).toBe('Hi @Jxane and @John ');
    expect(mentionTexts(doc)).toEqual(['@John']);
  });

  test('removes the whole mention with removeContent', () => {
    const { doc } = run(typeInsideJane, true);

    expect(doc.textContent).toBe('Hi  and @John ');
    expect(mentionTexts(doc)).toEqual(['@John']);
  });

  test('removes the mention when a character inside it is deleted', () => {
    const { doc } = run((state) => state.tr.delete(6, 7), true);

    expect(doc.textContent).toBe('Hi  and @John ');
  });

  test('removes a mention when a character is replaced, like autocorrect', () => {
    const { doc } = run((state) => state.tr.insertText('k', 7, 8), true);

    expect(doc.textContent).toBe('Hi  and @John ');
  });

  test('ignores typing right after a mention', () => {
    const { fix } = run((state) => state.tr.insertText('x', 9), true);

    expect(fix).toBeNull();
  });

  test('leaves text that replaced a whole mention alone', () => {
    // select "i @Jane a" and type "Z"
    const { doc } = run((state) => state.tr.insertText('Z', 2, 11), true);

    expect(doc.textContent).toBe('HZnd @John ');
    expect(mentionTexts(doc)).toEqual(['@John']);
  });

  test('keeps text typed over exactly a mention, without the mark', () => {
    // select "@Jane" and type "Z"
    const { doc } = run((state) => state.tr.insertText('Z', 4, 9), true);

    expect(doc.textContent).toBe('Hi Z and @John ');
    expect(mentionTexts(doc)).toEqual(['@John']);
  });

  test('keeps a mention set again with the same content', () => {
    const { doc } = run(
      (state) =>
        state.tr.replaceWith(0, state.doc.content.size, state.doc.content),
      true
    );

    expect(mentionTexts(doc)).toEqual(['@Jane', '@John']);
  });

  test('leaves text that replaced the whole document alone', () => {
    // select all and type "x"
    const { doc } = run(
      (state) => state.tr.insertText('x', 1, state.doc.content.size - 1),
      true
    );

    expect(doc.textContent).toBe('x');
  });

  test('keeps new content set over the old mentions as is', () => {
    const newContent = schema.node('doc', null, [
      schema.node('paragraph', null, [schema.text('New text')]),
    ]).content;
    const { doc } = run(
      (state) => state.tr.replaceWith(0, state.doc.content.size, newContent),
      true
    );

    expect(doc.textContent).toBe('New text');
  });

  test('removes a mention set with text that does not match it', () => {
    const newContent = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('Hi '),
        schema.text('@Jake', [schema.marks.mention!.create({ text: '@Jane' })]),
        schema.text(' and '),
        mention('@John'),
      ]),
    ]).content;
    const set = (state: EditorState) =>
      state.tr.replaceWith(0, state.doc.content.size, newContent);

    expect(run(set, true).doc.textContent).toBe('Hi  and @John');
    expect(run(set, false).doc.textContent).toBe('Hi @Jake and @John');
  });

  test('keeps a mention split into two text nodes with equal marks', () => {
    const newContent = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('@Ja', [schema.marks.mention!.create({ text: '@Jane' })]),
        // bold keeps ProseMirror from joining the two halves
        schema.text('ne', [
          schema.marks.mention!.create({ text: '@Jane' }),
          schema.marks.bold!.create(),
        ]),
      ]),
    ]).content;
    const { fix } = run(
      (state) => state.tr.replaceWith(0, state.doc.content.size, newContent),
      true
    );

    expect(fix).toBeNull();
  });

  describe('equal mentions next to each other', () => {
    // "A @Jane@Jane B": the first is 3..8, the second 8..13
    const edit = (change: (tr: Transaction) => Transaction, between = '') => {
      const nodes = [schema.text('A '), mention('@Jane')];
      if (between) nodes.push(schema.text(between));
      nodes.push(mention('@Jane'), schema.text(' B'));
      const oldState = EditorState.create({
        doc: schema.node('doc', null, [schema.node('paragraph', null, nodes)]),
      });
      const tr = change(oldState.tr);
      const newState = oldState.apply(tr);
      const fix = removeChangedMentions([tr], oldState, newState);
      const { doc } = fix ? newState.apply(fix) : newState;
      return [doc.textContent, mentionTexts(doc)];
    };

    test.each<[string, (tr: Transaction) => Transaction, string, string[]]>([
      [
        'deleting in the first',
        (tr) => tr.delete(5, 6),
        'A @Jane B',
        ['@Jane'],
      ],
      [
        'deleting in the second',
        (tr) => tr.delete(10, 11),
        'A @Jane B',
        ['@Jane'],
      ],
      [
        'typing in the second',
        (tr) => tr.insertText('x', 10),
        'A @Jane B',
        ['@Jane'],
      ],
      [
        'typing a space between',
        (tr) => tr.insertText(' ', 8),
        'A @Jane @Jane B',
        ['@Jane', '@Jane'],
      ],
      [
        'typing text between',
        (tr) => tr.insertText('hi', 8),
        'A @Janehi@Jane B',
        ['@Jane', '@Jane'],
      ],
      ['typing across both', (tr) => tr.insertText('z', 6, 10), 'A z B', []],
      [
        'replacing the first',
        (tr) => tr.insertText('z', 3, 8),
        'A z@Jane B',
        ['@Jane'],
      ],
      [
        'replacing the second',
        (tr) => tr.insertText('z', 8, 13),
        'A @Janez B',
        ['@Jane'],
      ],
      [
        'typing after them',
        (tr) => tr.insertText('z', 13),
        'A @Jane@Janez B',
        ['@Jane@Jane'],
      ],
    ])('%s', (_name, change, text, mentions) => {
      expect(edit(change)).toEqual([text, mentions]);
    });

    test('deleting the text between them keeps both', () => {
      expect(edit((tr) => tr.delete(8, 9), ' ')).toEqual([
        'A @Jane@Jane B',
        ['@Jane@Jane'],
      ]);
    });

    test('typing over a selection that ends in both keeps the text', () => {
      expect(edit((tr) => tr.insertText('z', 7, 11), ' ')).toEqual([
        'A z B',
        [],
      ]);
    });
  });

  test('keeps a mention whose spaces were collapsed by the HTML parser', () => {
    const newContent = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('@John Doe', [
          schema.marks.mention!.create({ text: '@John  Doe' }),
        ]),
      ]),
    ]).content;
    const { fix } = run(
      (state) => state.tr.replaceWith(0, state.doc.content.size, newContent),
      true
    );

    expect(fix).toBeNull();
  });

  test('removes two changed mentions in one edit', () => {
    const { doc } = run((state) => state.tr.delete(8, 16), true);

    expect(doc.textContent).toBe('Hi  ');
    expect(mentionTexts(doc)).toEqual([]);
  });

  describe('undo and redo with equal mentions', () => {
    const jane = (bold: boolean) =>
      bold
        ? [
            mention('@Ja', '@Jane'),
            schema.text('ne', [
              schema.marks.mention!.create({ text: '@Jane' }),
              schema.marks.bold!.create(),
            ]),
          ]
        : [mention('@Jane')];

    const exec = (state: EditorState, command: Command) => {
      let next = state;
      command(state, (tr) => {
        next = state.apply(tr);
      });
      return next;
    };

    test.each<[string, boolean, (tr: Transaction) => Transaction]>([
      ['removing the second, with formatting', true, (tr) => tr.delete(6, 11)],
      ['deleting in the second', false, (tr) => tr.delete(8, 9)],
      ['deleting its start', false, (tr) => tr.delete(6, 8)],
      ['typing between them', false, (tr) => tr.insertText(' ', 6)],
      ['typing across both', false, (tr) => tr.insertText('z', 4, 8)],
    ])('%s', (_name, bold, change) => {
      const before = EditorState.create({
        doc: schema.node('doc', null, [
          schema.node('paragraph', null, [...jane(false), ...jane(bold)]),
        ]),
        plugins: [
          history({ newGroupDelay: 0 }),
          new Plugin({
            appendTransaction: (trs, oldState, newState) =>
              removeChangedMentions(trs, oldState, newState),
          }),
        ],
      });
      const after = before.apply(change(before.tr));
      const undone = exec(after, undo);

      expect(undone.doc.toJSON()).toEqual(before.doc.toJSON());
      expect(exec(undone, redo).doc.toJSON()).toEqual(after.doc.toJSON());
    });
  });
});
