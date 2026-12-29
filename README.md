# Squeezebox trainer

A mixed reality practice app for 120-bass piano accordion. Plain HTML and JavaScript, no build step.

## Put it on your Quest

Mixed reality needs HTTPS or localhost, so pick one:

- **GitHub Pages or any web host:** upload this whole folder, then open its https:// address in the Quest browser.
- **USB cable (developer mode):** run these in this folder, then open http://localhost:8080 in the Quest browser.

      python3 -m http.server 8080
      adb reverse tcp:8080 tcp:8080

Press **Start in headset**.

## Learn to read

**Full sheet** hides the falling notes and shows the sheet music alone, the whole song at once if it fits. On longer songs the half you have finished turns to the music that comes next.

## Add songs

- Use **Add MusicXML or MIDI** on the page. Songs stay in that browser.
- Or put .musicxml, .xml, .mxl or .mid files in `songs/` and list them in `songs/songs.json`:

      ["my-waltz.mxl", { "file": "polka.mid", "title": "Beer garden polka", "level": "Medium" }]

Lyrics in a MusicXML file show under the notes, and the Lyrics button hides them. Words for the built-in songs are in `js/lyrics.js`.

Printed accordion labels on the bass staff are followed: `Am`, `G7` or `CM` over a note is a chord button, and a letter such as `B` is a bass button, or a counterbass button if it is underlined.

Repeats and first and second endings are followed. D.C., D.S. and coda jumps are not.

## Credits

The built-in songs are traditional or public domain melodies, arranged for this app. Greensleeves follows the CC0 accordion edition by Ralf Axel Gehlert at the [Mutopia Project](https://www.mutopiaproject.org).

The Brahms lullaby and Die Lorelei follow [Mutopia Project](https://www.mutopiaproject.org) editions. The Mexican melodies were checked against [Beth's Notes](https://www.bethsnotesplus.com), Muss i denn against the Ebersberger Liedersammlung, and Die Gedanken sind frei against the Wikibooks Liederbuch. The arrangements are new. Cielito Lindo (1882) and Las Chiapanecas (1897) are public domain in the United States, but may still be protected in countries that count from the composer's death.

Gymnopédie No. 1 (Erik Satie, 1888) is arranged for accordion from the [Mutopia Project](https://www.mutopiaproject.org) edition typeset by Evin Robertson, released as CC0.

The Toccata and Fugue in D minor (J. S. Bach, BWV 565) follow the [Mutopia Project](https://www.mutopiaproject.org) edition, released as CC0. They are new accordion arrangements with note lengths doubled for easier reading. The toccata is complete in outline; the fugue stops after its first section, with an added ending.
