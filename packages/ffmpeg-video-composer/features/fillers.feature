Feature: Cut spoken hesitations from a take

  `trimSilence.fillers` finds the "euh" with whisper.cpp, recomputes each cut on the audio, pins the cuts in the
  template and renders them. The take is spoken by a synthetic voice, generated when the scenario runs (no media
  is committed); the scenario is skipped without whisper.cpp, its base model, or the macOS voice.

  Scenario Outline: A <language> take loses its two spoken hesitations and renders again from the pin without Whisper
    Given a <language> take with two spoken hesitations read by "<voice>"
    And a template that cuts the <language> hesitations of the take
    When I run "leclap transcribe template.json --video take=take.mp4"
    Then the command succeeds
    And the template pins two hesitation cuts
    When I run "leclap render template.json --video take=take.mp4 -o out/take.mp4"
    Then the command succeeds
    And the render is shorter than the take by the pinned cuts, within one frame
    When I render again with no Whisper model available
    Then the command succeeds
    And the render has the same length again

    Examples:
      | language | voice    |
      | French   | Thomas   |
      | English  | Samantha |
