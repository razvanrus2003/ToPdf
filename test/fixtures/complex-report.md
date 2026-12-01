# Field survey report

The survey team uses this report to review measurements, figures, and follow-up work. [Jump to the data appendix](#data-appendix) to check navigation within the PDF.

## Survey workflow

```mermaid
flowchart TD
    A[Collect field readings] --> B{All readings present?}
    B -->|Yes| C[Calculate daily averages]
    B -->|No| D[Flag incomplete station]
    C --> E[Review plots and tables]
    D --> E
    E --> F[Archive the report]
```

> **Review note**
>
> Confirm that the quoted section stays indented and that the small image fits within the quote.
>
> <img src="tall-image.png" alt="Small gradient preview" width="100">
>
> | Check | Status |
> | :--- | :--- |
> | Calibration | Complete |
> | Station notes | Waiting for review |

## Measurements and analysis

1. **Validate each station.**
   - [x] Check the dates and units.
   - [ ] Review readings flagged during collection.
2. **Compare daily means.** Use $\bar{x}=\frac{1}{n}\sum_{i=1}^{n} x_i$ and refer to the instrument note.[^instrument]

$$
\begin{aligned}
\sigma^2 &= \frac{1}{n}\sum_{i=1}^n (x_i-\bar{x})^2 \\
\Delta &= \bar{x}_{\mathrm{north}}-\bar{x}_{\mathrm{south}}
\end{aligned}
$$

The next expression is deliberately wide to exercise equation fitting.

$$
R_{\mathrm{total}} =
R_{\mathrm{station01}} + R_{\mathrm{station02}} + R_{\mathrm{station03}} +
R_{\mathrm{station04}} + R_{\mathrm{station05}} + R_{\mathrm{station06}} +
R_{\mathrm{station07}} + R_{\mathrm{station08}} + R_{\mathrm{station09}}
$$

| Station | Reading | Notes |
| :--- | ---: | :--- |
| North ridge | 18.42 | Baseline reading, with repeated sampling after sunrise. |
| Draw | 17.88 | Temporary obstruction cleared before the second reading. |
| South bank | 19.03 | Compare against the previous survey and the [reference notes](#reference-notes). |

## Full-size figure

The next image uses the same local resource as the preview. It should be scaled proportionally and kept whole on a single page.

![Full-size blue-to-green gradient](tall-image.png)

The prose after the figure should remain selectable and appear at the regular body size.

## Data appendix

The 28 columns each have a unique value in the final row. Check that the first and last values appear on the same page.

| H0 | H1 | H2 | H3 | H4 | H5 | H6 | H7 | H8 | H9 | Ha | Hb | Hc | Hd | He | Hf | Hg | Hh | Hi | Hj | Hk | Hl | Hm | Hn | Ho | Hp | Hq | Hr |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A0 | A1 | A2 | A3 | A4 | A5 | A6 | A7 | A8 | A9 | Aa | Ab | Ac | Ad | Ae | Af | Ag | Ah | Ai | Aj | Ak | Al | Am | An | Ao | Ap | Aq | Ar |
| B0 | B1 | B2 | B3 | B4 | B5 | B6 | B7 | B8 | B9 | Ba | Bb | Bc | Bd | Be | Bf | Bg | Bh | Bi | Bj | Bk | Bl | Bm | Bn | Bo | Bp | Bq | Br |
| C0 | C1 | C2 | C3 | C4 | C5 | C6 | C7 | C8 | C9 | Ca | Cb | Cc | Cd | Ce | Cf | Cg | Ch | Ci | Cj | Ck | Cl | Cm | Cn | Co | Cp | Cq | Cr |
| D0 | D1 | D2 | D3 | D4 | D5 | D6 | D7 | D8 | D9 | Da | Db | Dc | Dd | De | Df | Dg | Dh | Di | Dj | Dk | Dl | Dm | Dn | Do | Dp | Dq | Dr |

## Reference notes

<details>
<summary>Export metadata</summary>

This disclosure block should include its contents in the PDF. The chemical formula H<sub>2</sub>O and area unit m<sup>2</sup> test inline HTML.

</details>

```json
{
  "stationId": "survey_station_identifier_intentionally_written_as_a_single_long_token_to_exercise_wrapping_across_the_printable_area_without_losing_any_characters",
  "unit": "degrees Celsius",
  "reviewed": true
}
```

Romanian — Temperatura medie a fost verificată.\
Arabic — تمت مراجعة متوسط درجة الحرارة.\
Japanese — 平均温度を確認しました。

[^instrument]: The field instrument was calibrated before the first reading.

End of field survey report.
