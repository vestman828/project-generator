본 프로젝트는 코드베이스를 기능 단위로 구성하는 **Package-by-Feature** 구조를 채택한다.  
Memo, Folder, Auth, Media, Backup 등 주요 기능을 각각 독립적인 모듈로 구분하고, 관련 코드를 해당 모듈 내부에 함께 배치한다.

---

Backend 전체는 **Modular Monolith** 구조를 따른다.  
이는 하나의 NestJS 애플리케이션과 하나의 배포 단위를 유지하면서도, 내부 코드를 기능 단위의 독립적인 모듈로 분리하는 방식이다.

각 모듈은 자신에게 필요한 Resolver 또는 Controller, Service, Repository, Schema 등을 소유하며, 다른 모듈의 내부 구현에 불필요하게 직접 의존하지 않는 것을 기본 원칙으로 한다.

Backend의 각 기능 모듈 내부는 불필요한 디렉터리 계층을 만들지 않고 평탄하게 구성하며, DTO와 같이 동일한 역할의 파일이 여러 개 존재하거나 증가하는 영역에 한해 별도의 하위 디렉터리로 구분한다.

각 모듈 내부에서는 단순한 **Layered Architecture**를 사용한다.

- `Resolver / Controller`
    
    - 외부 요청을 받는 진입점이다.
        
    - GraphQL 요청은 Resolver가 처리한다.
        
    - 이미지 업로드나 백업 ZIP 다운로드와 같은 바이너리 요청은 Controller가 처리할 수 있다.
        
    - 실제 기능 로직을 직접 수행하지 않고 Service에 위임한다.
        
- `Service`
    
    - 해당 기능의 주요 로직과 처리 흐름을 담당한다.
        
    - 입력값을 바탕으로 필요한 Repository 또는 다른 서비스를 호출하고 결과를 조합한다.
        
    - Memo의 공개 범위, Folder의 메모 구성 변경, 인증 상태 처리 등 기능별 정책을 담당한다.
        
- `Repository`
    
    - 데이터 영속화와 조회를 담당한다.
        
    - Mongoose를 이용한 MongoDB 접근 로직을 Service와 분리한다.
        
- `Schema`
    
    - MongoDB에 저장되는 데이터 구조를 정의한다.
        
    - Mongoose Schema 및 관련 모델 설정을 담당한다.
        

특정 기능 모듈에 종속되지 않고 여러 모듈에서 공통으로 사용하는 요소는 `common` 영역에 배치한다.

- `common/guards`
    
    - Resolver 또는 Controller가 요청을 처리하기 전에 접근 권한이나 인증 상태를 검사하는 Guard를 배치한다.
        
    - 관리자 인증 여부, RGB 인증 여부처럼 여러 기능 모듈에서 공통으로 사용할 수 있는 접근 제어 로직을 담당한다.
        
- `common/decorators`
    
    - 여러 Resolver 또는 Controller에서 공통으로 사용할 NestJS Custom Decorator를 배치한다.
        
    - 세션 정보나 인증 상태 등 요청 컨텍스트의 값을 일관된 방식으로 추출하거나, 반복되는 메타데이터 처리를 공통화하는 데 사용한다.
        
- `common/filters`
    
    - 여러 모듈에서 공통으로 적용할 예외 처리 로직을 배치한다.
        
    - 필요한 경우 예외를 일관된 GraphQL 또는 HTTP 오류 형태로 변환하거나, 공통적인 예외 처리 정책을 적용하는 데 사용한다.
        

`config`에는 MongoDB 연결 정보, 세션 설정, 파일 저장 경로, 환경변수와 같이 애플리케이션의 실행 환경 및 설정과 관련된 코드를 배치한다.

`common` 내부의 세부 디렉터리는 해당 공통 기능이 실제로 필요한 경우에 사용하며, 사용하지 않는 공통 계층을 형식적으로 추가하지 않는다.

이를 통해 하나의 애플리케이션으로 단순하게 배포하고 운영하면서도, 기능별 코드의 책임과 경계를 명확하게 유지한다.

```
backend/
└─ src/
   ├─ modules/
   │  ├─ memo/
   │  │  └─ dto/
   │  │
   │  ├─ folder/
   │  │  └─ dto/
   │  │
   │  ├─ auth/
   │  │
   │  ├─ media/
   │  │
   │  └─ backup/
   │
   ├─ common/
   │  ├─ guards/
   │  ├─ decorators/
   │  └─ filters/
   │
   └─ config/
```

---

Frontend 역시 **Package-by-Feature** 원칙을 따른다.  
Vue 3 애플리케이션 내부를 Memo, Folder, Auth, Media, Backup 등의 기능 단위로 나누며, 특정 기능과 관련된 Component, Composable, API, Utils를 해당 모듈 내부에 함께 배치한다.
이러한 하위 디렉터리는 해당 기능에서 실제로 필요한 경우에만 구성한다.

Frontend도 하나의 Vue 애플리케이션을 유지하면서, 기능별 모듈로 내부 구조를 분리한다.

각 모듈 내부의 책임은 다음과 같이 구분한다.

- `components`
    
    - 해당 기능을 표현하거나 조작하는 Vue Component를 배치한다.
        
    - 예: `MemoCard`, `MemoViewer`, `MemoEditor`
        
- `composables`
    
    - 해당 기능에서 사용하는 상태와 UI 로직을 관리한다.
        
    - 여러 Component에서 공유할 필요가 있는 Vue Composition API 로직을 배치한다.
        
- `api`
    
    - GraphQL 요청이나 HTTP 요청 등 Backend와의 통신을 담당한다.
		
- `utils`
    
    - 해당 기능에서만 사용하는 순수한 보조 로직을 배치한다.
        
    - Vue 상태나 Backend 통신에 직접 의존하지 않는 데이터 변환, 문자열 처리, 계산 등의 기능을 담당한다.
        
    - 여러 기능에서 공통으로 사용하는 Utility는 `shared/utils`에 배치한다.
	    

`pages`는 Vue Router가 직접 연결하는 화면 단위 Component를 배치한다.  
Page는 세부 기능을 직접 구현하기보다 필요한 기능 모듈의 Component와 Composable을 조합하여 하나의 화면을 구성하는 역할을 담당한다.

`shared`는 특정 기능에 종속되지 않고 여러 모듈에서 공통으로 사용하는 UI, Utility, Composable 등을 배치한다.

`app`은 전체 애플리케이션의 Router, GraphQL Client 설정, bootstrap 등 개별 기능 모듈을 조합하는 역할을 담당한다.

```
frontend/
└─ src/
   ├─ app/
   │  ├─ router/
   │  └─ graphql/
   │
   ├─ modules/
   │  ├─ memo/
   │  │  ├─ components/
   │  │  ├─ composables/
   │  │  └─ api/
   │  │
   │  ├─ folder/
   │  │  ├─ components/
   │  │  ├─ composables/
   │  │  └─ api/
   │  │
   │  ├─ auth/
   │  │  ├─ components/
   │  │  ├─ composables/
   │  │  └─ api/
   │  │
   │  ├─ media/
   │  │  ├─ components/
   │  │  └─ api/
   │  │
   │  └─ backup/
   │     ├─ components/
   │     └─ api/
   │
   ├─ pages/
   │
   └─ shared/
      ├─ components/
      ├─ composables/
      └─ utils/
```