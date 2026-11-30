Feature: Render an evidence video from content and configuration

  A project keeps its house style in leclap.config.json and writes one content.json per pull request;
  `leclap render evidence` turns the two into the before/after video, its poster and its manifest.

  # Duration, from the template defaults and the fixture:
  #   intro card                     4.0   (cards.introDuration)
  #   desktop  clipSeconds 4   + hold 3    (motion.hold, set to 3 in leclap.config.json; default 2.4)
  #   mobile   clipSeconds 4.8 + hold 3
  #   outro card                     3.4   (cards.outroDuration)
  #   three fades of 0.5 overlap    -1.5   (transition.duration)
  #   4.0 + 7.0 + 7.8 + 3.4 - 1.5 = 20.7 s
  # Holds: desktop starts at 4.0 - 0.5 = 3.5 and freezes at 1.5, so it holds from 5.0 to 8.0;
  # mobile starts at 3.5 + 7.0 - 0.5 = 10.0 and freezes at 2, so it holds from 12.0 to 15.0.
  Scenario: Evidence renders from content and config
    Given an evidence project with a landscape and a portrait viewport
    When I run "leclap render evidence --content content.json --poster --manifest -o out/evidence.mp4"
    Then the command succeeds
    And the files "out/evidence.mp4", "out/evidence.webp" and "out/evidence.mp4.manifest.json" exist
    And the video lasts 20.7 seconds
    And the "desktop" comparison holds two different frames still around 6.5 seconds
    And the "mobile" comparison holds two different frames still around 13.5 seconds

  # Each section's audio decodes up to one AAC frame past its picture; the assembly cuts every leg to its
  # section, so the audio ends with the picture (av_drift) and --qc exits 0.
  Scenario: the evidence render passes quality control
    Given an evidence project with a landscape and a portrait viewport
    When I run "leclap render evidence --content content.json --qc --json -o out/evidence.mp4"
    Then the command succeeds
    And no quality check fails
