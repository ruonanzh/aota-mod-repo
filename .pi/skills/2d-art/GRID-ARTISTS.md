# Dispatch Grid artwork

The lead agent makes the large champion portrait with the approved concept and palette.
Use the following briefs when delegating Grid artwork. Replace each bracketed value with the current design decision or path.

## Icon artist

> Draw [requested icons] from [approved concept path]. Read [design record] and use only [palette path] plus transparency.
> Use [reference paths] to check each slot's canvas and alpha.
> For the smallest symbol, preserve [first identifying feature] and [second identifying feature].
> Draw the small symbol first. Show the rendered PNG at native size and at integer zoom.
> For each other icon, communicate [gameplay effect] with a distinct silhouette.
> Render each named block from the editable Grid source.
> Return the source, PNGs and a list of fields, pixel sizes and alpha checks.

## Animation artist

> Use [approved concept path], [design record] and [palette path]. Face [direction] and carry [equipment] on [side].
> Use [template champion] for frame dimensions, foot position, offsets and timing.
> Draw the idle key pose first. Return its editable Grid block and PNG for comparison with the portrait and small symbol.
> Wait for the lead agent's comparison before drawing the remaining frames.
> After approval, draw [clip names]. Keep the feet and equipment aligned through each pose.
> Set the release frame to [visible action cue]. Check the clip at native size and check both facing directions.
> Return the Grid source, sprite sheet, clip layout and playback preview.
> Report the release frame index, time from clip start and any remaining visual differences.

## Lead review

1. View the portrait, small symbol and idle key pose together on the same background.
2. Check the two priority features, palette roles, silhouette, equipment position and facing direction.
3. If a feature is unclear, send the previous grid and one specific correction to its artist.
4. After the key pose passes review, release the animation artist to complete the clips.
5. Check the delivered pixels, atlas rectangles and frame timing. Test the intended game controls and an unaffected original.
