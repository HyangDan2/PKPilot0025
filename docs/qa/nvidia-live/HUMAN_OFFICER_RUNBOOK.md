# PKPilot0025-WO-LIVE-01 · Human Officer 요청서

> 이 문서는 NVIDIA Live LLM QA를 **실행만 남겨둔 상태**에서 사람이 한 번만 해주면 되는 등록 절차입니다.
> 등록이 끝나면 QA 실행·증거 수집·보고는 전부 에이전트가 자동으로 합니다.

## 왜 사람 손이 필요한가

- GitHub App(이 리포지토리에 커밋을 쓰는 주체)에 `workflows` 권한이 없습니다.
  - `git push` 결과: `refusing to allow a GitHub App to create or update workflow .github/workflows/live-llm-qa.yml without workflows permission`
  - REST API(`PUT /contents/...`)도 `403 Resource not accessible by integration`
- `workflow_dispatch`는 **기본 브랜치(main)에 워크플로 파일이 있어야** 실행 목록에 잡힙니다.
  그래서 `beta`와 `main` 두 곳 모두에 같은 파일이 필요합니다.
- 리포에는 이미 같은 우회 전례가 있습니다: `docs/ci/pages.yml.example`.

## 준비물

- YAML 본문: `docs/ci/live-llm-qa.yml.example` 에서 **맨 위 14줄 헤더를 뺀 나머지**
  (동일 내용 깨끗한 사본: 워크스페이스 `downloads/live-llm-qa.yml`, sha256 `7cfc778f…`,
  101줄, `name: Live LLM QA (NVIDIA)` 로 시작)

## 1단계 · beta 브랜치에 파일 추가

1. https://github.com/HyangDan2/PKPilot0025/new/beta?filename=.github/workflows/live-llm-qa.yml
2. 파일명 칸은 이미 `.github/workflows/live-llm-qa.yml`로 채워져 있습니다. 본문 전체를 붙여넣습니다.
3. Commit — 메시지는 아무거나 괜찮습니다(`[skip ci]` 붙여도 무방).

베타 푸시는 기존 `pages.yml`의 **빌드 잡만** 돌립니다(배포 아님). 제품에는 변화 없습니다.

## 2단계 · main 브랜치에 파일 추가 (⚠️ `[skip ci]` 필수)

1. https://github.com/HyangDan2/PKPilot0025/new/main?filename=.github/workflows/live-llm-qa.yml
2. 같은 본문을 붙여넣습니다.
3. **커밋 메시지에 반드시 `[skip ci]` 를 넣습니다.** 예: `ci(qa): add live-llm-qa workflow [skip ci]`
   - `[skip ci]`가 없으면 이 푸시가 `.github/workflows/pages.yml`을 깨워
     **프로덕션 GitHub Pages 재배포**가 실행됩니다. 이번 워크오더는 프로덕션 재배포를 승인하지 않았습니다.

## 3단계 · 알려주기

"beta·main 모두 올렸어" 한마디 주시면, 에이전트가 아래를 실행합니다.

```
gh workflow run live-llm-qa.yml --ref beta
gh run watch
gh run download <run-id> -n nvidia-live-qa-evidence
```

이후 증거물(리포트·결과 JSON·벤치마크 CSV·스크린샷·차트·툴 trace·비밀 스캔)을
`beta`에 커밋하고, 워크오더 8절 양식의 실제 수치를 보고합니다.

## 대안 (한 번만 권한 부여)

https://github.com/settings/installations → Pickle → Configure → Permissions →
**Workflows: Read and write** 저장.
이 경우 에이전트가 `beta`·`main` 양쪽에 `[skip ci]` 커밋으로 파일을 직접 올리고
바로 워크플로를 실행합니다.

## 실행되면 일어나는 일 (참고)

1. `npm ci` → `npm run build`(프로덕션 번들) → `dist/`에 키가 없는지 검사
2. Chromium 설치 → **러너 로컬(127.0.0.1) 전용 프록시** 기동(키는 프록시 프로세스만 보유, 브라우저에는 placeholder)
3. Gate A: 인증·/models·채팅·스트리밍·툴콜링·모델 선정·브라우저 CORS 측정
4. Gate B: 12개 항목 실제 에이전트 E2E (승인 게이트·체크포인트 복원·취소 포함)
5. Gate C: 리포의 30개 데이터셋 벤치마크(제공자 usage 기반 토큰/호출수, 쿼터 시 부분 결과)
6. 차트 2종·리포트·비밀 유출 스캔(Playwright trace 네트워크 기록 포함) → 아티팩트 업로드

소요: 대략 30~45분(모델 속도·호출 수에 따라 변동). 실행 1회당 모델 호출 상한은 프록시가 500회로 제한합니다.

## 안전장치

- API 키는 러너 환경변수와 프록시의 업스트림 헤더에만 존재하며 로그·아티팩트·스크린샷·trace에 남지 않습니다.
- 워크플로는 `push`/PR 자동 실행이 없고 수동 실행만 가능합니다.
- 제품 코드·제품 UI·`pages.yml`은 수정하지 않았습니다(변경 파일: `.github/workflows/live-llm-qa.yml`, `scripts/live-qa/*`, `tests/e2e/live-nvidia.spec.ts`).
