import type { AcademicExtraction, SubjectResult } from "./ocr.service.js";

export type ConsistencyCheckStatus =
  | "PASS"
  | "VIOLATION"
  | "INCONCLUSIVE"
  | "NOT_APPLICABLE";

export interface ConsistencyCheckItem {
  key: string;
  label: string;
  status: ConsistencyCheckStatus;
  expected?: string | number | null;
  actual?: string | number | null;
  tolerance?: string | null;
  detail: string;
  confidence?: number | null;
}

export interface AcademicConsistencyReport {
  overallStatus: "CONSISTENT" | "VIOLATIONS_FOUND" | "INCONCLUSIVE" | "NOT_APPLICABLE";
  checksPerformed: number;
  passed: number;
  violations: number;
  inconclusive: number;
  gradingProfileName: string;
  checks: ConsistencyCheckItem[];
  note: string;
}

export interface GradeBand {
  grade: string;
  minPercentage: number;
  maxPercentage: number;
  gradePoint: number;
}

export interface InstitutionGradingProfile {
  name: string;
  gpaScale: number; // e.g., 10 or 4
  percentageTolerance: number;
  marksTotalTolerance: number;
  gpaTolerance: number;
  /** Optional mapping from percentage bands to grades/points. Empty means do not assume a scale. */
  gradeBands: GradeBand[];
  /** Optional conversion factor from SGPA/CGPA to percentage when explicitly configured by the institution. */
  gpaToPercentageMultiplier?: number | null;
  gpaToPercentageOffset?: number | null;
}

/**
 * Default neutral profile: performs universal arithmetic/date checks only
 * and avoids hardcoding a university-specific grading band table.
 */
export const DEFAULT_GRADING_PROFILE: InstitutionGradingProfile = {
  name: "default_arithmetic_only",
  gpaScale: 10,
  percentageTolerance: 0.5,
  marksTotalTolerance: 0.5,
  gpaTolerance: 0.15,
  gradeBands: [],
  gpaToPercentageMultiplier: null,
  gpaToPercentageOffset: null,
};

const LOW_CONFIDENCE_FLOOR = 0.65;

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").replace(/%$/, "").trim();
    if (!cleaned) return null;
    const match = cleaned.match(/^-?\d+(?:\.\d+)?$/);
    if (!match) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseIssueDate(raw: unknown): Date | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO yyyy-mm-dd / yyyy/mm/dd
  const iso = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso?.[1] && iso[2] && iso[3]) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return dt;
    }
    return null;
  }

  // dd-mm-yyyy / dd/mm/yyyy
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy?.[1] && dmy[2] && dmy[3]) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return dt;
    }
    return null;
  }

  const parsed = Date.parse(trimmed);
  if (Number.isFinite(parsed)) return new Date(parsed);
  return null;
}

function parseAcademicYearSpan(raw: unknown): { startYear: number; endYear: number } | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const text = String(raw).replace(/[–—]/g, "-").trim();
  const range = text.match(/(\d{4})\s*[-/]\s*(\d{2,4})/);
  if (range?.[1] && range[2]) {
    const startYear = Number(range[1]);
    const endYear =
      range[2].length === 2 ? Number(`${range[1].slice(0, 2)}${range[2]}`) : Number(range[2]);
    if (Number.isFinite(startYear) && Number.isFinite(endYear)) {
      return { startYear, endYear };
    }
  }
  const single = text.match(/\b(19|20)\d{2}\b/);
  if (single?.[0]) {
    const yr = Number(single[0]);
    return { startYear: yr, endYear: yr };
  }
  return null;
}

function isLowConfidence(confidence: number | null | undefined): boolean {
  return typeof confidence === "number" && confidence < LOW_CONFIDENCE_FLOOR;
}

function resolveProfile(
  custom?: Partial<InstitutionGradingProfile> | null,
): InstitutionGradingProfile {
  if (!custom) return DEFAULT_GRADING_PROFILE;
  return {
    name: custom.name?.trim() || "institution_custom",
    gpaScale:
      typeof custom.gpaScale === "number" && custom.gpaScale > 0
        ? custom.gpaScale
        : DEFAULT_GRADING_PROFILE.gpaScale,
    percentageTolerance:
      typeof custom.percentageTolerance === "number" && custom.percentageTolerance >= 0
        ? custom.percentageTolerance
        : DEFAULT_GRADING_PROFILE.percentageTolerance,
    marksTotalTolerance:
      typeof custom.marksTotalTolerance === "number" && custom.marksTotalTolerance >= 0
        ? custom.marksTotalTolerance
        : DEFAULT_GRADING_PROFILE.marksTotalTolerance,
    gpaTolerance:
      typeof custom.gpaTolerance === "number" && custom.gpaTolerance >= 0
        ? custom.gpaTolerance
        : DEFAULT_GRADING_PROFILE.gpaTolerance,
    gradeBands: Array.isArray(custom.gradeBands) ? custom.gradeBands : [],
    gpaToPercentageMultiplier: custom.gpaToPercentageMultiplier ?? null,
    gpaToPercentageOffset: custom.gpaToPercentageOffset ?? null,
  };
}

function subjectIdentifier(subject: SubjectResult): string {
  if (subject.subject_code?.trim()) {
    return subject.subject_code.trim().toUpperCase().replace(/\s+/g, "");
  }
  return subject.subject_name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function runAcademicConsistencyChecks(
  extraction: AcademicExtraction,
  options?: {
    profile?: Partial<InstitutionGradingProfile> | null;
    now?: Date;
  },
): AcademicConsistencyReport {
  const profile = resolveProfile(options?.profile);
  const now = options?.now ?? new Date();
  const checks: ConsistencyCheckItem[] = [];
  const subjects = extraction.subjects ?? [];

  const totalMarks = toNumber(extraction.total_marks?.value);
  const totalMarksConf = extraction.total_marks?.confidence ?? null;
  const maxTotalMarks = toNumber(extraction.max_total_marks?.value);
  const maxTotalMarksConf = extraction.max_total_marks?.confidence ?? null;
  const percentage = toNumber(extraction.percentage?.value);
  const percentageConf = extraction.percentage?.confidence ?? null;
  const sgpa = toNumber(extraction.sgpa?.value);
  const sgpaConf = extraction.sgpa?.confidence ?? null;
  const cgpa = toNumber(extraction.cgpa?.value);
  const cgpaConf = extraction.cgpa?.confidence ?? null;

  // 1. Obtained vs maximum marks (per subject and overall)
  if (subjects.length > 0) {
    const boundsViolations: string[] = [];
    const uncertainBounds: string[] = [];
    for (const s of subjects) {
      if (s.marks_obtained !== null && s.marks_obtained !== undefined) {
        if (s.marks_obtained < 0) {
          boundsViolations.push(`${s.subject_name}: negative marks (${s.marks_obtained})`);
        } else if (
          s.max_marks !== null &&
          s.max_marks !== undefined &&
          s.marks_obtained > s.max_marks + 0.01
        ) {
          if (isLowConfidence(s.confidence)) {
            uncertainBounds.push(`${s.subject_name} (${s.marks_obtained}/${s.max_marks}, low OCR conf)`);
          } else {
            boundsViolations.push(`${s.subject_name} (${s.marks_obtained} > ${s.max_marks})`);
          }
        }
      }
      // Internal + external (+ practical) component check when present
      const parts = [s.internal_marks, s.external_marks, (s as { practical_marks?: number | null }).practical_marks].filter(
        (v): v is number => typeof v === "number" && Number.isFinite(v),
      );
      if (
        parts.length >= 2 &&
        typeof s.marks_obtained === "number" &&
        Math.abs(parts.reduce((a, b) => a + b, 0) - s.marks_obtained) > profile.marksTotalTolerance
      ) {
        if (isLowConfidence(s.confidence)) {
          uncertainBounds.push(`${s.subject_name} component sum mismatch (low OCR conf)`);
        } else {
          boundsViolations.push(
            `${s.subject_name} components (${parts.join("+")}=${parts.reduce((a, b) => a + b, 0)}) != obtained (${s.marks_obtained})`,
          );
        }
      }
    }
    if (boundsViolations.length > 0) {
      checks.push({
        key: "subject_marks_bounds",
        label: "Subject Obtained vs Maximum Marks",
        status: "VIOLATION",
        detail: `Impossible or inconsistent subject marks: ${boundsViolations.join("; ")}.`,
      });
    } else if (uncertainBounds.length > 0) {
      checks.push({
        key: "subject_marks_bounds",
        label: "Subject Obtained vs Maximum Marks",
        status: "INCONCLUSIVE",
        detail: `Potential bounds issues under low OCR confidence: ${uncertainBounds.join("; ")}.`,
      });
    } else {
      checks.push({
        key: "subject_marks_bounds",
        label: "Subject Obtained vs Maximum Marks",
        status: "PASS",
        detail: `All ${subjects.length} subject mark entries are within valid bounds.`,
      });
    }
  }

  // 2. Subject marks sum vs total marks
  if (subjects.length > 0 && totalMarks !== null) {
    const subjectsWithMarks = subjects.filter(
      (s) => typeof s.marks_obtained === "number" && Number.isFinite(s.marks_obtained),
    );
    const allLowConf =
      isLowConfidence(totalMarksConf) ||
      subjectsWithMarks.some((s) => isLowConfidence(s.confidence));
    if (subjectsWithMarks.length < subjects.length) {
      checks.push({
        key: "subject_sum_vs_total",
        label: "Sum of Subject Marks vs Total Marks",
        status: "INCONCLUSIVE",
        actual: totalMarks,
        detail: `Only ${subjectsWithMarks.length}/${subjects.length} subjects have extracted obtained marks; cannot sum reliably.`,
      });
    } else {
      const sumObtained = Number(
        subjectsWithMarks.reduce((acc, s) => acc + (s.marks_obtained ?? 0), 0).toFixed(2),
      );
      const diff = Math.abs(sumObtained - totalMarks);
      if (diff <= profile.marksTotalTolerance) {
        checks.push({
          key: "subject_sum_vs_total",
          label: "Sum of Subject Marks vs Total Marks",
          status: "PASS",
          expected: sumObtained,
          actual: totalMarks,
          tolerance: `±${profile.marksTotalTolerance}`,
          detail: `Sum of ${subjectsWithMarks.length} subjects (${sumObtained}) matches reported total marks (${totalMarks}).`,
        });
      } else if (allLowConf) {
        checks.push({
          key: "subject_sum_vs_total",
          label: "Sum of Subject Marks vs Total Marks",
          status: "INCONCLUSIVE",
          expected: sumObtained,
          actual: totalMarks,
          tolerance: `±${profile.marksTotalTolerance}`,
          detail: `Sum (${sumObtained}) differs from total (${totalMarks}), but OCR confidence is low; manual check required.`,
        });
      } else {
        checks.push({
          key: "subject_sum_vs_total",
          label: "Sum of Subject Marks vs Total Marks",
          status: "VIOLATION",
          expected: sumObtained,
          actual: totalMarks,
          tolerance: `±${profile.marksTotalTolerance}`,
          detail: `Sum of subject marks (${sumObtained}) does not match reported total marks (${totalMarks}).`,
        });
      }
    }
  }

  // 3. Total obtained vs max total marks
  if (totalMarks !== null && maxTotalMarks !== null) {
    if (maxTotalMarks <= 0 || totalMarks < 0 || totalMarks > maxTotalMarks + profile.marksTotalTolerance) {
      checks.push({
        key: "total_vs_max_marks",
        label: "Total Marks vs Maximum Marks",
        status: isLowConfidence(totalMarksConf) || isLowConfidence(maxTotalMarksConf) ? "INCONCLUSIVE" : "VIOLATION",
        expected: `0 to ${maxTotalMarks}`,
        actual: totalMarks,
        detail: `Reported total marks (${totalMarks}) exceeds or is incompatible with maximum marks (${maxTotalMarks}).`,
      });
    } else {
      checks.push({
        key: "total_vs_max_marks",
        label: "Total Marks vs Maximum Marks",
        status: "PASS",
        expected: `<= ${maxTotalMarks}`,
        actual: totalMarks,
        detail: `Total marks (${totalMarks}) is within maximum marks (${maxTotalMarks}).`,
      });
    }
  }

  // 4. Percentage calculation check
  if (percentage !== null) {
    if (percentage < 0 || percentage > 100) {
      checks.push({
        key: "percentage_calculation",
        label: "Percentage Calculation & Range",
        status: isLowConfidence(percentageConf) ? "INCONCLUSIVE" : "VIOLATION",
        expected: "0–100%",
        actual: `${percentage}%`,
        detail: `Reported percentage (${percentage}%) is outside the valid 0–100% range.`,
      });
    } else if (totalMarks !== null && maxTotalMarks !== null && maxTotalMarks > 0) {
      const computedPct = Number(((totalMarks / maxTotalMarks) * 100).toFixed(2));
      const diff = Math.abs(computedPct - percentage);
      const lowConf =
        isLowConfidence(percentageConf) ||
        isLowConfidence(totalMarksConf) ||
        isLowConfidence(maxTotalMarksConf);
      if (diff <= profile.percentageTolerance) {
        checks.push({
          key: "percentage_calculation",
          label: "Percentage Calculation & Range",
          status: "PASS",
          expected: `${computedPct}%`,
          actual: `${percentage}%`,
          tolerance: `±${profile.percentageTolerance}%`,
          detail: `Computed (${totalMarks}/${maxTotalMarks} = ${computedPct}%) matches reported percentage (${percentage}%).`,
        });
      } else if (lowConf) {
        checks.push({
          key: "percentage_calculation",
          label: "Percentage Calculation & Range",
          status: "INCONCLUSIVE",
          expected: `${computedPct}%`,
          actual: `${percentage}%`,
          tolerance: `±${profile.percentageTolerance}%`,
          detail: `Computed percentage (${computedPct}%) differs from reported (${percentage}%), but OCR confidence is low.`,
        });
      } else {
        checks.push({
          key: "percentage_calculation",
          label: "Percentage Calculation & Range",
          status: "VIOLATION",
          expected: `${computedPct}%`,
          actual: `${percentage}%`,
          tolerance: `±${profile.percentageTolerance}%`,
          detail: `Computed percentage (${computedPct}%) does not match reported percentage (${percentage}%).`,
        });
      }
    } else {
      checks.push({
        key: "percentage_calculation",
        label: "Percentage Calculation & Range",
        status: "INCONCLUSIVE",
        actual: `${percentage}%`,
        detail: "Percentage is within 0–100%, but total/max marks are missing to verify the calculation.",
      });
    }
  }

  // 5. SGPA range & optional credit-weighted GPA verification
  if (sgpa !== null) {
    if (sgpa < 0 || sgpa > profile.gpaScale + 0.001) {
      checks.push({
        key: "sgpa_validation",
        label: "SGPA Validation",
        status: isLowConfidence(sgpaConf) ? "INCONCLUSIVE" : "VIOLATION",
        expected: `0–${profile.gpaScale}`,
        actual: sgpa,
        detail: `Reported SGPA (${sgpa}) exceeds the configured scale (0–${profile.gpaScale}).`,
      });
    } else if (profile.gradeBands.length > 0 && subjects.length > 0) {
      // Credit-weighted SGPA check only when institution explicitly supplies grade bands
      const bandMap = new Map(profile.gradeBands.map((b) => [b.grade.toUpperCase(), b]));
      let weightedSum = 0;
      let totalCredits = 0;
      let complete = true;
      for (const s of subjects) {
        const cr = typeof s.credits === "number" && s.credits > 0 ? s.credits : null;
        const band = s.grade ? bandMap.get(s.grade.trim().toUpperCase()) : undefined;
        if (cr === null || !band) {
          complete = false;
          break;
        }
        weightedSum += cr * band.gradePoint;
        totalCredits += cr;
      }
      if (complete && totalCredits > 0) {
        const computedSgpa = Number((weightedSum / totalCredits).toFixed(2));
        const diff = Math.abs(computedSgpa - sgpa);
        checks.push({
          key: "sgpa_validation",
          label: "SGPA Validation (Credit-Weighted)",
          status:
            diff <= profile.gpaTolerance
              ? "PASS"
              : isLowConfidence(sgpaConf)
                ? "INCONCLUSIVE"
                : "VIOLATION",
          expected: computedSgpa,
          actual: sgpa,
          tolerance: `±${profile.gpaTolerance}`,
          detail:
            diff <= profile.gpaTolerance
              ? `Credit-weighted SGPA (${computedSgpa}) matches reported SGPA (${sgpa}).`
              : `Credit-weighted SGPA (${computedSgpa}) differs from reported SGPA (${sgpa}).`,
        });
      } else {
        checks.push({
          key: "sgpa_validation",
          label: "SGPA Validation",
          status: "INCONCLUSIVE",
          actual: sgpa,
          detail: "SGPA is within scale, but subject credits/grade points are incomplete for weighted verification.",
        });
      }
    } else {
      checks.push({
        key: "sgpa_validation",
        label: "SGPA Validation",
        status: "PASS",
        expected: `0–${profile.gpaScale}`,
        actual: sgpa,
        detail: `SGPA (${sgpa}) is within valid scale (0–${profile.gpaScale}). No institution-specific grading table configured for formula cross-check.`,
      });
    }
  }

  // 6. CGPA range & optional institution-configured percentage relation
  if (cgpa !== null) {
    if (cgpa < 0 || cgpa > profile.gpaScale + 0.001) {
      checks.push({
        key: "cgpa_validation",
        label: "CGPA Validation",
        status: isLowConfidence(cgpaConf) ? "INCONCLUSIVE" : "VIOLATION",
        expected: `0–${profile.gpaScale}`,
        actual: cgpa,
        detail: `Reported CGPA (${cgpa}) exceeds the configured scale (0–${profile.gpaScale}).`,
      });
    } else if (
      percentage !== null &&
      typeof profile.gpaToPercentageMultiplier === "number"
    ) {
      const offset = profile.gpaToPercentageOffset ?? 0;
      const expectedPct = Number((cgpa * profile.gpaToPercentageMultiplier + offset).toFixed(2));
      const diff = Math.abs(expectedPct - percentage);
      checks.push({
        key: "cgpa_validation",
        label: "CGPA vs Percentage Conversion",
        status:
          diff <= profile.percentageTolerance + 1.0
            ? "PASS"
            : isLowConfidence(cgpaConf) || isLowConfidence(percentageConf)
              ? "INCONCLUSIVE"
              : "VIOLATION",
        expected: `${expectedPct}%`,
        actual: `${percentage}%`,
        detail: `Institution formula check: CGPA ${cgpa} × ${profile.gpaToPercentageMultiplier}${offset ? ` + ${offset}` : ""} = ${expectedPct}% vs reported ${percentage}%.`,
      });
    } else {
      checks.push({
        key: "cgpa_validation",
        label: "CGPA Validation",
        status: "PASS",
        expected: `0–${profile.gpaScale}`,
        actual: cgpa,
        detail: `CGPA (${cgpa}) is within valid scale (0–${profile.gpaScale}).`,
      });
    }
  }

  // 7. Grade-to-marks consistency (only when institution grading bands are explicitly configured)
  if (profile.gradeBands.length > 0 && subjects.length > 0) {
    const mismatches: string[] = [];
    const checkedCount = subjects.filter((s) => {
      if (
        !s.grade ||
        s.marks_obtained === null ||
        s.marks_obtained === undefined ||
        !s.max_marks ||
        s.max_marks <= 0
      ) {
        return false;
      }
      const pct = (s.marks_obtained / s.max_marks) * 100;
      const expectedBand = profile.gradeBands.find(
        (b) => pct >= b.minPercentage - 0.01 && pct <= b.maxPercentage + 0.01,
      );
      if (
        expectedBand &&
        expectedBand.grade.toUpperCase() !== s.grade.trim().toUpperCase()
      ) {
        mismatches.push(
          `${s.subject_name}: marks=${pct.toFixed(1)}% expects ${expectedBand.grade}, got ${s.grade}`,
        );
      }
      return true;
    }).length;

    if (checkedCount > 0) {
      checks.push({
        key: "grade_marks_consistency",
        label: "Grade-to-Marks Consistency",
        status: mismatches.length > 0 ? "VIOLATION" : "PASS",
        detail:
          mismatches.length > 0
            ? `Grade/marks inconsistencies under '${profile.name}': ${mismatches.join("; ")}.`
            : `All ${checkedCount} graded subjects match '${profile.name}' grade bands.`,
      });
    }
  }

  // 8. Duplicate / missing subjects check
  if (subjects.length > 0) {
    const seen = new Set<string>();
    const duplicates: string[] = [];
    const blankNames = subjects.filter((s) => !s.subject_name?.trim()).length;
    for (const s of subjects) {
      const key = subjectIdentifier(s);
      if (seen.has(key)) duplicates.push(s.subject_name || key);
      seen.add(key);
    }
    if (duplicates.length > 0 || blankNames > 0) {
      checks.push({
        key: "subject_integrity",
        label: "Subject List Integrity",
        status: "INCONCLUSIVE",
        detail: [
          duplicates.length > 0 ? `Duplicate subject entries detected: ${duplicates.join(", ")}.` : "",
          blankNames > 0 ? `${blankNames} subject row(s) are missing a name.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
    } else {
      checks.push({
        key: "subject_integrity",
        label: "Subject List Integrity",
        status: "PASS",
        detail: `${subjects.length} unique subjects extracted without blanks or duplicates.`,
      });
    }
  }

  // 9. Issue date validity & future-date check + academic year alignment
  const issueDateRaw = extraction.issue_date?.value;
  if (issueDateRaw !== null && issueDateRaw !== undefined && String(issueDateRaw).trim()) {
    const issueDate = parseIssueDate(issueDateRaw);
    const issueConf = extraction.issue_date?.confidence ?? null;
    if (!issueDate) {
      checks.push({
        key: "issue_date_validity",
        label: "Issue Date Validity",
        status: "INCONCLUSIVE",
        actual: String(issueDateRaw),
        detail: `Issue date '${String(issueDateRaw)}' could not be unambiguously parsed.`,
      });
    } else {
      // Allow 24h timezone slack
      const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      if (issueDate > tomorrow) {
        checks.push({
          key: "issue_date_validity",
          label: "Issue Date Validity",
          status: isLowConfidence(issueConf) ? "INCONCLUSIVE" : "VIOLATION",
          expected: `<= ${now.toISOString().slice(0, 10)}`,
          actual: issueDate.toISOString().slice(0, 10),
          detail: `Issue date (${issueDate.toISOString().slice(0, 10)}) is in the future.`,
        });
      } else {
        const academicSpan = parseAcademicYearSpan(extraction.academic_year?.value);
        if (academicSpan && issueDate.getUTCFullYear() < academicSpan.startYear) {
          checks.push({
            key: "issue_date_validity",
            label: "Issue Date vs Academic Year",
            status:
              isLowConfidence(issueConf) || isLowConfidence(extraction.academic_year?.confidence)
                ? "INCONCLUSIVE"
                : "VIOLATION",
            expected: `>= ${academicSpan.startYear}`,
            actual: issueDate.toISOString().slice(0, 10),
            detail: `Issue date (${issueDate.toISOString().slice(0, 10)}) precedes the stated academic year (${String(extraction.academic_year?.value)}).`,
          });
        } else {
          checks.push({
            key: "issue_date_validity",
            label: "Issue Date Validity",
            status: "PASS",
            actual: issueDate.toISOString().slice(0, 10),
            detail: academicSpan
              ? `Issue date (${issueDate.toISOString().slice(0, 10)}) is valid and consistent with academic year ${String(extraction.academic_year?.value)}.`
              : `Issue date (${issueDate.toISOString().slice(0, 10)}) is a valid non-future date.`,
          });
        }
      }
    }
  }

  const passed = checks.filter((c) => c.status === "PASS").length;
  const violations = checks.filter((c) => c.status === "VIOLATION").length;
  const inconclusive = checks.filter((c) => c.status === "INCONCLUSIVE").length;

  let overallStatus: AcademicConsistencyReport["overallStatus"];
  if (checks.length === 0) {
    overallStatus = "NOT_APPLICABLE";
  } else if (violations > 0) {
    overallStatus = "VIOLATIONS_FOUND";
  } else if (inconclusive > 0 && passed === 0) {
    overallStatus = "INCONCLUSIVE";
  } else if (inconclusive > 0) {
    overallStatus = "INCONCLUSIVE";
  } else {
    overallStatus = "CONSISTENT";
  }

  return {
    overallStatus,
    checksPerformed: checks.length,
    passed,
    violations,
    inconclusive,
    gradingProfileName: profile.name,
    checks,
    note: "University-specific grading rules are never hardcoded; configure an InstitutionGradingProfile to enable grade-band or credit-weighted GPA validation.",
  };
}

