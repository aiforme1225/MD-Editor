# 사이트 구축 안내: 나만의 MD-Editor를 처음부터 만들기

MD-Editor를 내 주소에 올리고 Google 쪽 설정까지 마치는 방법입니다. 코드를 작성할 필요 없이 순서대로 따라 하면 됩니다.

- 기준: 2026년 12월의 Google 및 Cloudflare 공식 문서. 관리 화면은 바뀔 수 있으므로 버튼 이름이나 위치가 조금 다를 수 있습니다
- 다른 언어: [繁體中文](../架站說明.md), [English](../en/self-hosting.md), [日本語](../ja/self-hosting.md)
- 문서의 `https://내-주소`는 모두 내 주소로 바꾸세요. 예: `https://my-notes-editor.pages.dev`

## 목차

1. [전체 과정 이해하기](#1-전체-과정-이해하기)
2. [코드 받기](#2-코드-받기)
3. [먼저 한 번 배포해 주소 정하기](#3-먼저-한-번-배포해-주소-정하기)
4. [Google 설정: 모드 고르기](#4-google-설정-모드-고르기)
5. [Google 설정 A: 개인 모드(나만 사용)](#5-google-설정-a-개인-모드나만-사용)
6. [Google 설정 B: 외부 테스트 모드(나와 친구가 사용)](#6-google-설정-b-외부-테스트-모드나와-친구가-사용)
7. [클라이언트 ID를 사이트에 넣기](#7-클라이언트-id를-사이트에-넣기)
8. [Drive의 오른쪽 버튼 메뉴에 MD-Editor 표시하기](#8-drive의-오른쪽-버튼-메뉴에-md-editor-표시하기)
9. [완료 후 확인](#9-완료-후-확인)
10. [내 컴퓨터에서 실행하기(개발용)](#10-내-컴퓨터에서-실행하기개발용)
11. [업데이트, 주소 변경, 중지](#11-업데이트-주소-변경-중지)
12. [문제 해결](#12-문제-해결)

---

## 1. 전체 과정 이해하기

MD-Editor는 프런트엔드만 있는 웹 페이지입니다. 백엔드 서버도 데이터베이스도 없으며, 노트는 사용자의 브라우저와 Google Drive 사이에서만 오갑니다.

두 가지가 필요합니다.

| 항목 | 용도 | 비용 |
|---|---|---|
| **웹 호스팅** | 빌드한 웹 파일을 올려 두는 곳. 이 안내는 Cloudflare Pages를 사용하며 다른 호스팅의 조건도 설명합니다 | 개인용은 무료 요금제로 충분합니다 |
| **Google OAuth 클라이언트 ID** | 사이트가 Google 로그인과 Drive 액세스를 요청할 수 있게 합니다 | 개인 사용량은 보통 무료입니다 |

전체 흐름:

```
코드 받기 → 한 번 배포해 주소 정하기 → 그 주소로 Google에서 클라이언트 ID 만들기
        → 클라이언트 ID를 사이트에 넣고 다시 배포 → Drive 오른쪽 버튼 메뉴 설정 → 완료
```

> [!IMPORTANT]
> 왜 직접 만들어야 하나요? 클라이언트 ID는 주소와 연결되어 있습니다. 다른 사람의 클라이언트 ID는 내 주소에서 쓸 수 없으므로 사이트를 만드는 사람마다 자신의 것이 필요합니다.

> [!NOTE]
> **클라이언트 ID**만 필요합니다. 웹 페이지 코드에 그대로 나타나며 비밀 정보가 아닙니다.
> Google이 함께 주는 **클라이언트 보안 비밀번호(Client secret)는 이 프로젝트에서 전혀 쓰지 않습니다**. 어떤 설정에도 넣지 말고 GitHub에 커밋하지도 마세요.

---

## 2. 코드 받기

둘 중 하나를 고르세요.

- **Fork(권장)**: GitHub 프로젝트 페이지 오른쪽 위의 ‘Fork’를 눌러 내 계정에 복사합니다. 업데이트가 쉽고 자동으로 배포할 수 있습니다
- **다운로드**: ‘Code → Download ZIP’을 눌러 압축을 풉니다. 3.2의 명령으로 배포할 때 알맞습니다

---

## 3. 먼저 한 번 배포해 주소 정하기

아직 클라이언트 ID가 없어 사이트는 열리지만 로그인은 할 수 없습니다. 정상입니다. 먼저 배포하는 이유는 주소를 확정하기 위해서입니다.

### 3.1 방법 1: Cloudflare Pages를 GitHub에 연결(권장)

1. [Cloudflare](https://dash.cloudflare.com/)에 가입하고 로그인합니다
2. ‘**Workers & Pages**’ → ‘**Create application**’으로 갑니다
3. 페이지 맨 아래에서 **Pages**로 가는 링크(‘Get started’ 또는 ‘Continue to Pages’)를 찾아 ‘**Import an existing Git repository**’를 고릅니다

   > **주의**: 지금 Cloudflare는 새 프로젝트에 기본으로 **Workers**를 안내합니다. 반드시 **Pages**를 고르세요. 이 프로젝트의 `_redirects`와 `_headers`는 Pages에 맞춰 작성되어 있어 Workers로 배포하려면 설정을 따로 바꿔야 합니다.

4. GitHub를 골라 승인하고 Fork한 프로젝트를 선택한 뒤 ‘**Begin setup**’을 누릅니다
5. 빌드 설정을 입력합니다.

   | 항목 | 입력할 내용 |
   |---|---|
   | Project name | 원하는 이름. `https://<이름>.pages.dev`가 주소가 됩니다 |
   | Production branch | `main` |
   | Framework preset | None |
   | Build command | `npm run build` |
   | Build output directory | `dist` |

6. ‘**Save and Deploy**’를 누르고 빌드가 끝날 때까지 기다립니다
7. 정식 주소(예: `https://my-notes-editor.pages.dev`)를 적어 둡니다. 이미 쓰이는 이름이면 Cloudflare가 임의의 문자를 붙이므로 **실제로 표시된 주소를 기준으로 하세요**

빌드가 실패하고 Node 버전에 관한 내용이 나오면 ‘Settings → Variables and Secrets’에서 `NODE_VERSION` = `22.12.0` 이상을 추가하세요.

### 3.2 방법 2: 명령으로 업로드(GitHub에 연결하지 않음)

[Node.js](https://nodejs.org/) 22.12 이상이 필요합니다. 프로젝트 폴더에서 실행하세요.

```bash
npm ci
npm run build
npx wrangler login
npx wrangler pages project create
npx wrangler pages deploy dist
```

- 처음에는 브라우저가 열려 Cloudflare 로그인을 요청하고, 프로젝트 이름과 정식 브랜치(`main` 입력)를 묻습니다
- 이 방법으로 만든 프로젝트는 나중에 GitHub에 연결할 수 없습니다. 바꾸려면 새 프로젝트를 만드세요

### 3.3 다른 호스팅

정적 웹 호스팅이면 어디든 되지만 세 가지 조건을 갖춰야 합니다.

1. **HTTPS**(Google 로그인에 필요)
2. **파일을 찾을 수 없는 모든 주소에 상태 코드 200으로 `index.html`을 반환**. 이 앱은 `/open`, `/v/...`, `/auth/callback` 같은 경로를 쓰므로 이 설정이 없으면 로그인에 실패합니다
3. **보안 헤더 적용**: 내용은 `public/_headers`에 있습니다. 호스팅이 이 파일을 지원하지 않으면 서버에 같은 헤더를 설정하세요

사이트는 도메인의 최상위에 있어야 하며 하위 경로(예: `example.com/editor/`)에는 둘 수 없습니다. 그래서 GitHub Pages의 프로젝트 페이지(`계정.github.io/프로젝트`)는 알맞지 않습니다.

---

## 4. Google 설정: 모드 고르기

| | A. 개인 모드(Personal) | B. 외부 테스트 모드(External/Testing) |
|---|---|---|
| 로그인할 수 있는 사람 | **만든 Google 계정만** | 목록에 있는 계정, 최대 100개 |
| Google 심사 | 필요 없음 | 필요 없음 |
| ‘Google에서 확인하지 않은 앱’ 경고 | 없음 | 있음. ‘계속’을 누르면 됩니다 |
| 다시 승인 | 7일 제한 없음 | **7일마다 다시 동의해야 함** |
| 나중에 다른 모드로 변경 | 불가. 새 Google Cloud 프로젝트가 필요 | 개인 모드로 바꿀 수 없음 |
| 알맞은 경우 | 나만 사용 | 내 계정이 여러 개이거나 친구도 사용 |

- 계정 하나로 나만 쓴다 → [5절](#5-google-설정-a-개인-모드나만-사용)
- 다른 계정도 쓴다 → [6절](#6-google-설정-b-외부-테스트-모드나와-친구가-사용)

> [!NOTE]
> B는 이 프로젝트를 개발할 때 실제로 사용하고 확인한 방식입니다. A는 Google의 비교적 새로운 기능으로 규칙은 공식 문서에서 가져왔으며, **이 프로젝트에서 아직 처음부터 끝까지 실제로 시험하지 않았습니다**. A에서 문제가 생기면 B를 쓰세요.

> [!CAUTION]
> 불특정 다수에게 로그인을 개방하는 것은 권하지 않습니다. MD-Editor에는 Drive 전체를 읽고 쓰는 권한(`drive`)이 필요하며 Google은 이를 ‘제한된 범위’로 분류합니다. 공개 서비스로 제공하려면 Google의 확인을 받아야 하고 외부 보안 평가가 필요할 수도 있습니다.

---

## 5. Google 설정 A: 개인 모드(나만 사용)

1. **평소 노트를 두는 Google 계정**으로 로그인하고 [개인 모드 설정 페이지](https://console.cloud.google.com/auth/overview/personal)를 엽니다
2. 프로젝트: 없으면 자동으로 만들어집니다. ‘Create a new project’를 골라 직접 이름을 지어도 됩니다
3. Application type은 ‘**Web application**’(웹 애플리케이션)을 고릅니다
4. **Authorized redirect URIs**(승인된 리디렉션 URI)에 추가합니다.

   ```
   https://내-주소/auth/callback
   ```

5. **Authorized JavaScript origins**(승인된 JavaScript 원본) 항목이 있으면 추가합니다.

   ```
   https://내-주소
   ```

   이 페이지에 항목이 없으면 만든 뒤 ‘Google Auth Platform → 클라이언트(Clients)’에서 해당 클라이언트를 열어 추가하세요. **반드시 입력해야 합니다**. 편집 중 다시 로그인할 때 사용합니다
6. ‘Use this client for an AI-powered agent’는 선택하지 마세요
7. 서비스 약관에 동의하고 ‘Continue’를 누른 뒤 **Client ID**(클라이언트 ID)를 복사합니다
8. Drive API 사용 설정: 위쪽에서 같은 프로젝트가 선택되어 있는지 확인하고 [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)를 열어 ‘**사용**’을 누릅니다

이제 [7절](#7-클라이언트-id를-사이트에-넣기)로 가세요.

---

## 6. Google 설정 B: 외부 테스트 모드(나와 친구가 사용)

### 6.1 프로젝트를 만들고 Drive API 사용 설정

1. [Google Cloud Console](https://console.cloud.google.com/)을 열고 Google 계정으로 로그인합니다
2. 위쪽 프로젝트 메뉴 → ‘**새 프로젝트**’에서 이름(예: `my-md-editor`)을 정해 만든 뒤 그 프로젝트로 바꿉니다
3. [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com)를 열고 ‘**사용**’을 누릅니다

### 6.2 동의 화면 설정

1. 왼쪽 메뉴 → ‘**Google Auth Platform**’ → ‘**시작하기(Get started)**’
2. 입력합니다.

   | 항목 | 입력할 내용 |
   |---|---|
   | 앱 이름 | 원하는 이름. 로그인할 때 표시됩니다 |
   | 사용자 지원 이메일 | 내 Gmail. **로그인하는 사람에게 보일 수 있습니다**. 신경 쓰이면 다른 계정으로 프로젝트를 만드세요 |
   | 대상(Audience) | **외부(External)** |
   | 연락처 정보 | 내 이메일. Google이 알림을 보낼 때 사용합니다 |

3. 사용자 데이터 정책에 동의하고 ‘만들기’를 누릅니다

### 6.3 권한 범위 추가

1. ‘Google Auth Platform’ → ‘**데이터 액세스(Data Access)**’ → ‘범위 추가 또는 삭제’
2. 다음 두 개를 추가합니다(목록에 없으면 맨 아래 ‘직접 범위 추가’에 붙여 넣기).

   ```
   https://www.googleapis.com/auth/drive
   https://www.googleapis.com/auth/drive.install
   ```

3. ‘업데이트’를 누른 뒤 ‘저장’을 누릅니다

| 범위 | 필요한 이유 |
|---|---|
| `drive` | 보관함 전체의 노트를 읽어 파일 트리, 검색, 백링크를 만들고 편집한 노트를 저장합니다 |
| `drive.install` | Drive 오른쪽 버튼 메뉴의 ‘연결 앱’에 앱을 표시합니다 |

### 6.4 테스트 사용자 추가

1. ‘Google Auth Platform’ → ‘**대상(Audience)**’
2. 게시 상태가 ‘**테스트 중(Testing)**’인지 확인합니다
3. ‘테스트 사용자’에서 ‘사용자 추가’를 누르고 Gmail을 입력해 저장합니다. **내 계정도 추가해야 합니다**

### 6.5 클라이언트 ID 만들기

1. ‘Google Auth Platform’ → ‘**클라이언트(Clients)**’ → ‘클라이언트 만들기’
2. 애플리케이션 유형은 ‘**웹 애플리케이션**’을 고르고 이름은 자유롭게 정합니다
3. 주소를 입력합니다.

   | 항목 | 추가할 내용 |
   |---|---|
   | 승인된 JavaScript 원본 | `https://내-주소` |
   | 승인된 리디렉션 URI | `https://내-주소/auth/callback` |

   내 컴퓨터에서 개발하려면 `http://localhost:5173`과 `http://localhost:5173/auth/callback`도 각각 추가하세요

4. ‘만들기’를 누르고 **클라이언트 ID**를 복사합니다. 형식은 `숫자-영문숫자.apps.googleusercontent.com`입니다

> [!IMPORTANT]
> 주소가 정확히 같아야 합니다. JavaScript 원본은 **`/`로 끝나면 안 되고**, 리디렉션 URI는 정확히 `/auth/callback`으로 끝나야 합니다. 설정이 적용되기까지 몇 분 걸릴 수 있습니다.

---

## 7. 클라이언트 ID를 사이트에 넣기

클라이언트 ID는 **빌드할 때** 웹 페이지에 기록되므로 입력한 뒤 **반드시 다시 배포**해야 합니다.

### Cloudflare Pages를 GitHub에 연결한 경우(3.1)

1. Pages 프로젝트 → ‘**Settings**’ → ‘**Variables and Secrets**’를 엽니다
2. Production 환경에 변수를 추가합니다.

   | 이름 | 값 |
   |---|---|
   | `VITE_GOOGLE_CLIENT_ID` | 복사한 클라이언트 ID |

   유형은 일반 텍스트(Text)면 됩니다
3. ‘**Deployments**’에서 최신 배포의 ‘**Retry deployment**’를 골라 다시 빌드합니다

### 명령으로 업로드한 경우(3.2)

`.env.example`을 `.env.local`로 복사하고 클라이언트 ID를 입력합니다.

```
VITE_GOOGLE_CLIENT_ID=내-클라이언트-ID
```

다시 빌드해서 업로드합니다.

```bash
npm run build
npx wrangler pages deploy dist
```

`.env.local`은 `.gitignore`에 들어 있어 커밋되지 않습니다.

### 로그인해 보기

`https://내-주소`를 열고 ‘Google 계정으로 로그인’을 누르세요. B 모드에서는 ‘Google에서 확인하지 않은 앱’이라고 나오지만 직접 만든 사이트이므로 ‘계속’(또는 ‘고급’ → ‘…(으)로 이동’)을 누르면 됩니다.

로그인하면 홈에서 ‘보관함 열기…’와 ‘노트 열기…’를 쓸 수 있습니다. **여기까지 하면 이미 사용할 수 있습니다**. 다음 절은 Drive의 오른쪽 버튼 메뉴에서도 열 수 있게 하는 설정입니다.

---

## 8. Drive의 오른쪽 버튼 메뉴에 MD-Editor 표시하기

### 8.1 Drive UI 통합 설정

1. Google Cloud Console에서 같은 프로젝트가 선택되어 있는지 확인합니다
2. ‘**API 및 서비스**’ → ‘**사용 설정된 API 및 서비스**’ → ‘**Google Drive API**’ → ‘**Drive UI 통합(Drive UI integration)**’ 탭을 엽니다
3. 입력합니다.

   | 항목 | 입력할 내용 |
   |---|---|
   | 애플리케이션 이름 | 예: `MD-Editor`. 오른쪽 버튼 메뉴에 표시됩니다 |
   | 간단한 설명, 자세한 설명 | 자유롭게 작성 |
   | 애플리케이션 아이콘 | `public/icons/`의 `icon-16.png`, `icon-32.png`, `icon-64.png`, `icon-128.png`, `icon-256.png` 업로드 |
   | 열기 URL(Open URL) | `https://내-주소/open` |
   | 기본 MIME 유형 | `text/markdown`, `text/x-markdown` |
   | 기본 파일 확장자 | `md` |

4. OAuth 동의 화면을 자동으로 표시하는 옵션은 **선택하지 마세요**(Google이 중단한 방식입니다)
5. ‘**제출**’을 누릅니다

아이콘은 24시간쯤 지나야 나타날 수 있습니다. 여기에는 `localhost`를 넣을 수 없으며 반드시 정식 주소를 써야 합니다.

### 8.2 권한 승인

1. 사이트를 열고 한 번 로그인합니다(이미 로그인했다면 ‘로그아웃하고 로컬 데이터 지우기’를 한 뒤 다시 로그인해야 새 설정이 적용됩니다)
2. 권한 화면에서 **모든** 권한에 동의합니다
3. [Google Drive](https://drive.google.com/)를 새로고침하고 `.md` 파일을 오른쪽 버튼으로 누르면 → ‘**연결 앱**’에 내 앱이 보입니다

보이면 8.3은 건너뛰어도 됩니다.

### 8.3 그래도 보이지 않으면: Marketplace SDK 설정

이 프로젝트를 개발할 때는 8.1과 이 단계를 모두 했으며, 이 단계가 꼭 필요한지는 따로 시험하지 않았습니다. 8.2까지 해도 나타나지 않을 때만 하세요.

1. 같은 프로젝트에서 ‘**Google Workspace Marketplace SDK**’를 사용 설정합니다(이름이 비슷한 Marketplace API가 아니라 **SDK**입니다)
2. ‘**앱 구성(App Configuration)**’을 엽니다.

   | 항목 | 선택 |
   |---|---|
   | 앱 공개 상태 | 공개를 고르고 ‘비공개 등록(Unlisted)’을 선택. 개인 Gmail은 공개만 고를 수 있으며 **저장한 뒤에는 바꿀 수 없습니다** |
   | 설치 설정 | 개인 + 관리자 설치 |
   | 앱 통합 | Drive 앱 선택 |
   | OAuth 범위 | 6.3과 같은 두 개 |

3. 필수 항목을 채우고 **초안만 저장하세요. 심사에 제출하거나 게시하지 마세요**
4. ‘테스트 사용자’ 항목이 있으면 사용할 계정을 추가합니다
5. 8.2를 다시 합니다

### 8.4 알려진 제한

Drive 왼쪽 위의 ‘신규 → 더보기’ 메뉴에는 MD-Editor가 **나타나지 않습니다**. ‘파일 만들기’를 설정해도 효과가 없는 것을 확인했으며, Marketplace에 정식으로 등록해야 하는 것으로 보입니다. 새 노트는 MD-Editor의 파일 트리에서 만드세요.

---

## 9. 완료 후 확인

**바로 실제 노트에 쓰지 마세요.** Drive에 테스트 폴더를 만들고 `.obsidian`이라는 하위 폴더와 `.md` 파일 몇 개를 넣은 뒤 다음을 확인하세요.

- [ ] 홈에서 로그인할 수 있고 ‘보관함 열기…’에 테스트 폴더가 보관함으로 표시된다
- [ ] 노트를 열고 몇 글자를 입력하면 상태 표시줄이 ‘저장됨’으로 바뀐다
- [ ] Drive에서 파일 내용이 업데이트되어 있다
- [ ] `.md`를 오른쪽 버튼으로 눌러 MD-Editor로 열 수 있다
- [ ] `https://내-주소/help`를 새로고침하면 사용 설명서가 보인다(3.3의 주소 설정이 올바르다는 뜻)

실제로 쓰기 전에 Drive에서 보관함 폴더를 오른쪽 버튼으로 누르고 → ‘다운로드’해서 백업을 보관하세요. 사용법은 [사용 설명서](user-guide.md)를 보세요.

---

## 10. 내 컴퓨터에서 실행하기(개발용)

Node.js 22.12 이상이 필요합니다.

1. Google의 클라이언트 설정에 `http://localhost:5173`과 `http://localhost:5173/auth/callback`을 추가합니다(6.5 참고)
2. `.env.example`을 `.env.local`로 복사하고 클라이언트 ID를 입력합니다
3. 실행합니다.

```bash
npm ci
npm run dev
```

4. http://localhost:5173 을 엽니다

Google에 등록한 주소와 같아야 하므로 포트는 5173으로 고정되어 있습니다. Drive의 오른쪽 버튼 메뉴는 정식 주소만 지정할 수 있어 내 컴퓨터에서는 시험할 수 없습니다.

다른 명령:

| 명령 | 용도 |
|---|---|
| `npm run check` | 타입 검사 |
| `npm test` | 테스트 실행 |
| `npm run build` | `dist/`에 빌드 |

---

## 11. 업데이트, 주소 변경, 중지

**업데이트**

- GitHub에 연결한 경우: Fork에서 ‘Sync fork’를 누르면 Cloudflare가 자동으로 다시 배포합니다
- 명령으로 업로드한 경우: 새 코드를 내려받고 내 `.env.local`은 그대로 둔 채 다시 빌드해서 업로드합니다

**주소를 바꾸거나 내 도메인 사용하기**

1. Cloudflare Pages 프로젝트의 ‘Custom domains’에 도메인을 추가합니다
2. Google의 클라이언트 설정에 새 주소의 JavaScript 원본과 리디렉션 URI를 추가합니다
3. Drive UI 통합의 ‘열기 URL’을 업데이트합니다

아직 업로드하지 않은 초안은 이전 주소의 브라우저 데이터에 남아 옮겨지지 않습니다. 바꾸기 전에 모든 노트가 ‘저장됨’인지 확인하세요.

**언어와 후원 링크**

- 화면은 중국어 번체, 영어, 일본어, 한국어를 지원하며 브라우저 언어에 따라 자동으로 선택됩니다. 따로 설정할 것은 없습니다
- 홈, 사용 설명서, 편집기 제목 표시줄의 커피잔 버튼은 원작자의 후원 페이지로 연결됩니다. 내 링크로 바꾸거나 숨기려면 `src/ui/sponsor.ts`를 고친 뒤 다시 배포하세요

**중지**

1. 사용자마다 [Google 계정의 서드 파티 연결](https://myaccount.google.com/connections)에서 액세스 권한을 삭제합니다
2. Cloudflare Pages 프로젝트와 Google Cloud 프로젝트를 삭제합니다

Drive의 노트에는 영향이 없습니다.

---

## 12. 문제 해결

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `VITE_GOOGLE_CLIENT_ID가 설정되지 않았습니다` | 변수를 넣지 않았거나 넣은 뒤 다시 배포하지 않았습니다(7절) |
| `redirect_uri_mismatch` | 리디렉션 URI가 다릅니다. `https://내-주소/auth/callback`인지, 불필요한 `/`가 없는지, `http`로 쓰지 않았는지 확인하세요 |
| `origin_mismatch` | JavaScript 원본을 추가하지 않았거나 끝에 `/`가 있습니다 |
| `access_denied`, ‘액세스 차단됨’, 앱이 테스트 중이라는 메시지 | B 모드: 이 계정이 테스트 사용자 목록에 없습니다(6.4) |
| `client_user_mismatch` | A 모드: 프로젝트를 만든 Google 계정이 아닌 계정으로 로그인했습니다 |
| `invalid_client` | 클라이언트 ID가 틀렸거나 일부만 붙여 넣었거나, 클라이언트 보안 비밀번호를 붙여 넣었습니다 |
| 로그인은 되지만 Drive를 읽지 못함(403) | Google Drive API를 사용 설정하지 않았거나 다른 프로젝트에서 설정했습니다. 방금 설정했다면 몇 분 기다리세요 |
| 로그인 후 액세스 권한이 없다고 나옴 | 권한 화면에서 선택하지 않은 항목이 있습니다. 다시 로그인해 모두 선택하세요 |
| 로그인 후 404가 나옴 | 호스팅이 모든 주소를 `index.html`로 보내지 않습니다(3.3의 2번) |
| Cloudflare 미리보기 주소(`xxxx.프로젝트.pages.dev`)에서 로그인할 수 없음 | 미리보기 주소는 Google에 등록되어 있지 않습니다. 정식 주소를 쓰세요 |
| 며칠마다 다시 동의해야 함 | B 모드의 정상적인 제한입니다(7일) |
| 회사나 학교 계정으로 승인할 수 없음 | 관리자가 심사받지 않은 앱을 막았을 수 있습니다. 관리자에게 문의하거나 개인 계정을 쓰세요 |
| 오른쪽 버튼 메뉴에 앱이 없음 | 순서대로 확인하세요: Drive UI 통합을 제출했는지, 다시 로그인해 모든 권한에 동의했는지, Drive를 새로고침했는지, `.md` 파일을 오른쪽 버튼으로 눌렀는지. 마지막으로 8.3을 하세요 |

### 공식 문서

- Google: [Google Auth Platform 시작하기(개인 모드 포함)](https://support.google.com/cloud/answer/15544987), [대상 관리(테스트 사용자, 7일 제한)](https://support.google.com/cloud/answer/15549945), [OAuth 클라이언트 관리](https://support.google.com/cloud/answer/15549257), [Drive UI 통합 설정](https://developers.google.com/workspace/drive/api/guides/enable-sdk), [Marketplace SDK 설정](https://developers.google.com/workspace/marketplace/enable-configure-sdk)
- Cloudflare: [Pages의 Git 통합](https://developers.cloudflare.com/pages/get-started/git-integration/), [직접 업로드](https://developers.cloudflare.com/pages/get-started/direct-upload/), [빌드 환경 버전](https://developers.cloudflare.com/pages/configuration/build-image/)
