Feature: Compile a template descriptor

  The core renders a JSON template descriptor into a finished mp4 and rejects
  malformed descriptors without throwing.

  Scenario: Render a self-contained color card
    Given the color-card template
    When I compile it to a temp build dir
    Then an mp4 file is produced
    And its probed duration is greater than 0

  Scenario: Reject an invalid template
    Given a template missing required fields
    When I compile the invalid template
    Then compilation fails without throwing

  Scenario: A comparison section renders two panes in sync
    Given the comparison template with two --video captures
    When I compile it with the captures bound
    Then an mp4 file is produced
    And its probed duration matches the comparison timeline
    And the first pane holds still while the section text keeps moving

  Scenario: Captures under a path with spaces, commas and brackets render
    Given the comparison template with captures under a path full of punctuation
    When I compile it with the captures bound
    Then an mp4 file is produced
    And its probed duration matches the comparison timeline
    And the first pane holds still while the section text keeps moving

  Scenario: A capture shorter than the comparison window is refused
    Given the comparison template with a 2 second "before" capture
    When I compile it with the captures bound
    Then compilation fails without throwing
