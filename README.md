# PixelSnap

브라우저에서만 동작하는 100% 클라이언트 사이드 이미지 미니툴 — 압축·포맷 변환, SNS 비율 크롭, EXIF·GPS 메타데이터 제거.

**Live:** https://e0ruv.github.io/pixelsnap/

## 기능

1. **압축 & 포맷 변환** — JPG·PNG·WebP·GIF 여러 장 일괄 처리, 출력 포맷 WebP/JPEG/PNG, 품질 10–100%, 최대 가로·세로 크기 조절(비율 유지 옵션), 원본→변환 용량 비교 및 감소율, 개별 저장 / 모두 저장.
2. **SNS 비율 크롭** — 1:1(인스타 피드), 4:5(인스타 세로), 9:16(릴스·쇼츠·스토리), 16:9(유튜브 썸네일), 3:4(네컷·룩북). 캔버스 드래그 + 가로/세로 위치·확대 슬라이더, 출력 해상도(원본/긴 변 1080/2160), PNG·JPEG 저장.
3. **EXIF 제거** — Canvas 재인코딩으로 EXIF·XMP·코멘트 블록을 제거. 원본과 출력 파일의 바이트를 실제로 검사해(JPEG APP1 `Exif`, PNG `eXIf`, WebP `EXIF`) 결과를 표시.

## 프라이버시

모든 처리는 브라우저의 Canvas API로만 이루어지며, 어떤 이미지도 서버로 전송되지 않습니다. 백엔드·API 키·추적 스크립트가 없습니다.

## 구조

```
index.html      # UI + SEO 메타(OG, Twitter Card, JSON-LD WebApplication)
css/style.css   # 다크 스튜디오 UI (iPhone 390px / desktop 1440px / 320px 대응)
js/app.js       # 압축·크롭·EXIF 로직 (의존성 없음)
favicon.svg
robots.txt / sitemap.xml
```

## 한계 (정직한 안내)

- GIF는 첫 프레임만 변환됩니다 (애니메이션 보존 안 함).
- EXIF 제거는 재인코딩이므로 손실 포맷(JPEG/WebP)에서는 품질 설정에 따라 약간의 손실이 있습니다.
- 진행률 표시·ZIP 묶음 저장은 없고, "모두 저장"은 파일을 순서대로 저장합니다.
- 오프라인 캐시(PWA)는 지원하지 않습니다.
