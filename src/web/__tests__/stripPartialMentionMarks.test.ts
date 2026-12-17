import { Fragment, Schema } from '@tiptap/pm/model';
import { stripPartialMentionMarks } from '../pmPlugins/MentionPlugin/stripPartialMentionMarks';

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

const mentioned = (text: string, attrText: string) =>
  schema.text(text, [schema.marks.mention!.create({ text: attrText })]);

// "Hi @Jake and @John", where "@Jake" claims to be "@Jane"
const pasted = Fragment.from(
  schema.node('paragraph', null, [
    schema.text('Hi '),
    mentioned('@Jake', '@Jane'),
    schema.text(' and '),
    mentioned('@John', '@John'),
  ])
);

const mentionTexts = (fragment: Fragment) => {
  const texts: string[] = [];
  fragment.descendants((node) => {
    if (node.isText && schema.marks.mention!.isInSet(node.marks)) {
      texts.push(node.text!);
    }
  });
  return texts;
};

describe('stripPartialMentionMarks', () => {
  test('keeps the text of a pasted mismatched mention by default', () => {
    const result = stripPartialMentionMarks(pasted);

    expect(result.firstChild!.textContent).toBe('Hi @Jake and @John');
    expect(mentionTexts(result)).toEqual(['@John']);
  });

  test('drops the text of a pasted mismatched mention with removeContent', () => {
    const result = stripPartialMentionMarks(pasted, true);

    expect(result.firstChild!.textContent).toBe('Hi  and @John');
    expect(mentionTexts(result)).toEqual(['@John']);
  });

  test('keeps a valid mention split by formatting with removeContent', () => {
    const split = Fragment.from(
      schema.node('paragraph', null, [
        schema.text('a '),
        mentioned('@Ja', '@Jane'),
        schema.text('ne', [
          schema.marks.mention!.create({ text: '@Jane' }),
          schema.marks.bold!.create(),
        ]),
        schema.text(' z'),
      ])
    );
    const result = stripPartialMentionMarks(split, true);

    expect(result.firstChild!.textContent).toBe('a @Jane z');
    expect(mentionTexts(result)).toEqual(['@Ja', 'ne']);
  });

  test('keeps two equal mentions pasted next to each other', () => {
    const pair = Fragment.from(
      schema.node('paragraph', null, [
        mentioned('@Jane', '@Jane'),
        mentioned('@Jane', '@Jane'),
      ])
    );

    expect(stripPartialMentionMarks(pair, true).firstChild!.textContent).toBe(
      '@Jane@Jane'
    );
  });

  test.each([
    ['@Jane', '@Ja'],
    ['ne', '@Jane'],
  ])('keeps only the whole mention of "%s" and "%s"', (first, second) => {
    const pair = Fragment.from(
      schema.node('paragraph', null, [
        mentioned(first, '@Jane'),
        mentioned(second, '@Jane'),
      ])
    );

    expect(stripPartialMentionMarks(pair, true).firstChild!.textContent).toBe(
      '@Jane'
    );
  });

  test.each(['Hi @Jane', '@Janet', '@Jane @Jane'])(
    'removes "%s", which is not a sequence of the mention',
    (text) => {
      const wrong = Fragment.from(
        schema.node('paragraph', null, [mentioned(text, '@Jane')])
      );

      expect(
        stripPartialMentionMarks(wrong, true).firstChild!.textContent
      ).toBe('');
    }
  );

  test('keeps touching mentions whose spaces were collapsed', () => {
    const pair = Fragment.from(
      schema.node('paragraph', null, [
        mentioned('@John Doe@John Doe', '@John  Doe'),
      ])
    );

    expect(stripPartialMentionMarks(pair, true).firstChild!.textContent).toBe(
      '@John Doe@John Doe'
    );
  });
});
