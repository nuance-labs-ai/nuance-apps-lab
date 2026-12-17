# say-box

A text box for typing a turn to the persona instead of speaking it. It is how
an app is used with no microphone, and how a script drives one.

## Use it

```js
import { createSayBox } from "@nuance-app-library/say-box";

const box = createSayBox({
  container: document.querySelector("#controls"),
  getConversation: () => conversation,
  onSent: (text) => line("You", text),
  onProblem: (why) => line("note", why),
});

// when a session is up and she can take a typed turn
box.open();
// when it ends
box.close();
```

| | |
| --- | --- |
| `open()` | Shows and enables the box. Returns `false`, and stays shut, when the session cannot take a typed turn. |
| `close()` | Hides, disables and empties it. |
| `available()` | Whether this session can take a typed turn. |
| `send(text)` | Sends one turn without the form. Resolves to whether it went. |
| `element` | The `<form>` itself. |

The box asks the conversation's `canSendText()` when there is one, and
otherwise checks that it has a `sendText` method. An empty turn is not sent.
A send that fails is reported through `onProblem`.

## The elements

The box renders a form with the id `say`, holding an input `say-text` and a
button `say-send` (`SAY_IDS`). It starts hidden and disabled, so a script can
wait for the input to be enabled before typing.

It also adds one CSS rule to the document, `#say[hidden] { display: none
!important; }`, so that an app's own `display` rule for `#say` cannot show
the box while it is hidden. The rule is exported as `SAY_BOX_STYLES`, and the
`<style>` element carries the id `SAY_STYLE_ID`.

## Configuration

| Option | Default | What it does |
| --- | --- | --- |
| `container` | required | Where the form goes. |
| `getConversation` | required | Returns the live conversation, or `null`. |
| `onSent` | none | Called with the text of a turn that was sent. |
| `onProblem` | none | Called with the reason a turn was not sent. |
| `placeholder` | a prompt to type a turn | The input's placeholder. |
| `ariaLabel` | a prompt to type a turn | What a screen reader calls the input. |
| `sendLabel` | `"send"` | The button's text. |
| `sendClass` | none | A class for the button. |

## Files

- `src/index.js`: the whole package, with no dependencies.
