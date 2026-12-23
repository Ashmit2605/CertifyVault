from __future__ import annotations

import logging
from dataclasses import dataclass

import cv2
import numpy as np

logger = logging.getLogger(__name__)


@dataclass
class AlignmentResult:
    aligned_bgr: np.ndarray
    method: str
    quality: float
    warnings: list[str]


def _resize_to_max(image: np.ndarray, max_dimension: int) -> np.ndarray:
    h, w = image.shape[:2]
    longest = max(h, w)
    if longest <= max_dimension:
        return image
    scale = max_dimension / float(longest)
    return cv2.resize(
        image,
        (max(1, int(w * scale)), max(1, int(h * scale))),
        interpolation=cv2.INTER_AREA,
    )


def _best_coarse_rotation(
    uploaded_gray: np.ndarray,
    reference_gray: np.ndarray,
) -> tuple[int, np.ndarray]:
    """Quickly check 0/90/180/270 degree rotations by aspect ratio & thumbnail correlation."""
    ref_h, ref_w = reference_gray.shape[:2]
    candidates = [
        (0, uploaded_gray),
        (90, cv2.rotate(uploaded_gray, cv2.ROTATE_90_CLOCKWISE)),
        (180, cv2.rotate(uploaded_gray, cv2.ROTATE_180)),
        (270, cv2.rotate(uploaded_gray, cv2.ROTATE_90_COUNTERCLOCKWISE)),
    ]
    ref_thumb = cv2.resize(reference_gray, (160, 160), interpolation=cv2.INTER_AREA).astype(np.float32)
    ref_thumb -= ref_thumb.mean()
    ref_norm = float(np.linalg.norm(ref_thumb)) + 1e-6

    ref_landscape = ref_w >= ref_h
    best_deg = 0
    best_score = -1.0
    best_img = uploaded_gray

    for deg, cand in candidates:
        ch, cw = cand.shape[:2]
        cand_landscape = cw >= ch
        aspect_bonus = 0.08 if cand_landscape == ref_landscape else 0.0
        thumb = cv2.resize(cand, (160, 160), interpolation=cv2.INTER_AREA).astype(np.float32)
        thumb -= thumb.mean()
        norm = float(np.linalg.norm(thumb)) + 1e-6
        corr = float(np.sum(thumb * ref_thumb) / (norm * ref_norm))
        score = corr + aspect_bonus
        if score > best_score:
            best_score = score
            best_deg = deg
            best_img = cand

    return best_deg, best_img


def align_document_page(
    uploaded_bgr: np.ndarray,
    original_bgr: np.ndarray,
    max_dimension: int = 1600,
) -> AlignmentResult:
    """Align uploaded document page image onto the original reference coordinate frame.

    Handles resolution differences, coarse rotation, cropping, and perspective skew.
    """
    warnings: list[str] = []
    orig_work = _resize_to_max(original_bgr, max_dimension)
    target_h, target_w = orig_work.shape[:2]
    orig_gray = cv2.cvtColor(orig_work, cv2.COLOR_BGR2GRAY)

    up_work = _resize_to_max(uploaded_bgr, max_dimension)
    up_gray = cv2.cvtColor(up_work, cv2.COLOR_BGR2GRAY)

    # Check coarse 90-degree rotations before feature matching
    best_deg, _ = _best_coarse_rotation(up_gray, orig_gray)
    if best_deg == 90:
        up_work = cv2.rotate(up_work, cv2.ROTATE_90_CLOCKWISE)
        warnings.append("Aligned uploaded page with 90-degree clockwise rotation.")
    elif best_deg == 180:
        up_work = cv2.rotate(up_work, cv2.ROTATE_180)
        warnings.append("Aligned uploaded page with 180-degree rotation.")
    elif best_deg == 270:
        up_work = cv2.rotate(up_work, cv2.ROTATE_90_COUNTERCLOCKWISE)
        warnings.append("Aligned uploaded page with 270-degree rotation.")

    up_gray = cv2.cvtColor(up_work, cv2.COLOR_BGR2GRAY)

    # 1. Try ORB feature matching + RANSAC homography (robust to crop, scale, perspective)
    try:
        orb = cv2.ORB_create(nfeatures=2500)
        kp1, des1 = orb.detectAndCompute(up_gray, None)
        kp2, des2 = orb.detectAndCompute(orig_gray, None)

        if des1 is not None and des2 is not None and len(kp1) >= 12 and len(kp2) >= 12:
            matcher = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=False)
            knn_matches = matcher.knnMatch(des1, des2, k=2)
            good_matches = []
            for pair in knn_matches:
                if len(pair) == 2 and pair[0].distance < 0.78 * pair[1].distance:
                    good_matches.append(pair[0])

            if len(good_matches) >= 12:
                src_pts = np.float32([kp1[m.queryIdx].pt for m in good_matches]).reshape(-1, 1, 2)
                dst_pts = np.float32([kp2[m.trainIdx].pt for m in good_matches]).reshape(-1, 1, 2)
                homography, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
                if homography is not None and mask is not None:
                    inliers = int(mask.sum())
                    inlier_ratio = inliers / max(1, len(good_matches))
                    det = float(np.linalg.det(homography[:2, :2]))
                    # Reject degenerate / wildly distorted warps
                    if inliers >= 10 and inlier_ratio >= 0.35 and 0.1 < abs(det) < 10.0:
                        warped = cv2.warpPerspective(
                            up_work,
                            homography,
                            (target_w, target_h),
                            flags=cv2.INTER_LINEAR,
                            borderMode=cv2.BORDER_CONSTANT,
                            borderValue=(255, 255, 255),
                        )
                        quality = min(1.0, round(inlier_ratio, 4))
                        return AlignmentResult(
                            aligned_bgr=warped,
                            method="orb_homography",
                            quality=quality,
                            warnings=warnings,
                        )
    except Exception as exc:
        logger.debug("ORB homography alignment skipped: %s", type(exc).__name__)

    # 2. Fallback: resize uploaded page to reference dimensions
    resized = cv2.resize(
        up_work,
        (target_w, target_h),
        interpolation=cv2.INTER_AREA if up_work.shape[1] > target_w else cv2.INTER_CUBIC,
    )
    resized_gray = cv2.cvtColor(resized, cv2.COLOR_BGR2GRAY)

    # Try mild affine ECC refinement for tiny shifts/scaling
    try:
        warp_matrix = np.eye(2, 3, dtype=np.float32)
        criteria = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 40, 1e-4)
        cc, warp_matrix = cv2.findTransformECC(
            orig_gray, resized_gray, warp_matrix, cv2.MOTION_EUCLIDEAN, criteria
        )
        if cc > 0.5:
            aligned = cv2.warpAffine(
                resized,
                warp_matrix,
                (target_w, target_h),
                flags=cv2.INTER_LINEAR + cv2.WARP_INVERSE_MAP,
                borderMode=cv2.BORDER_CONSTANT,
                borderValue=(255, 255, 255),
            )
            return AlignmentResult(
                aligned_bgr=aligned,
                method="ecc_euclidean",
                quality=round(float(min(1.0, max(0.0, cc))), 4),
                warnings=warnings,
            )
    except cv2.error:
        pass

    warnings.append(
        "Feature-based alignment had low confidence; fell back to resized comparison."
    )
    return AlignmentResult(
        aligned_bgr=resized,
        method="resize_fallback",
        quality=0.5,
        warnings=warnings,
    )

