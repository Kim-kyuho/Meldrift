# 보드 줌과 패닝

## 줌 값

보드 자체는 scale로 확대/축소하고, wrapper는 실제 스크롤 영역을 확보한다.

```tsx
<div
  style={{
    width: `${boardWidth * boardZoom}px`,
    height: `${boardHeight * boardZoom}px`,
  }}
>
  <div
    className="meldrift-board"
    style={{
      width: `${boardWidth}px`,
      height: `${boardHeight}px`,
      transform: `scale(${boardZoom})`,
      transformOrigin: "top left",
    }}
  />
</div>
```

이유:

- `transform: scale()`은 실제 레이아웃 크기를 바꾸지 않는다.
- 스크롤 영역은 wrapper가 `width * zoom`, `height * zoom`으로 확보한다.

## 좌표 변환

화면 좌표를 보드 좌표로 변환할 때 zoom으로 나눈다.

```tsx
const getBoardPoint = (clientX: number, clientY: number) => {
  const board = document.querySelector(".meldrift-board");
  const rect = board?.getBoundingClientRect();

  return {
    x: rect ? (clientX - rect.left) / boardZoom : clientX,
    y: rect ? (clientY - rect.top) / boardZoom : clientY,
  };
};
```

## 보드 패닝

포인터 시작점과 스크롤 시작점을 ref에 저장하고, 이동량만큼 scroll 위치를 바꾼다.

```tsx
type BoardPanState = {
  pointerId: number;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
  moved: boolean;
};

const boardPanRef = useRef<BoardPanState | null>(null);
const suppressBoardClickRef = useRef(false);
```

```tsx
const handleBoardPanStart = (event: ReactPointerEvent<HTMLElement>) => {
  const scrollElement = event.currentTarget;

  boardPanRef.current = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: scrollElement.scrollLeft,
    scrollTop: scrollElement.scrollTop,
    moved: false,
  };
};
```

```tsx
const handleBoardPanMove = (event: ReactPointerEvent<HTMLElement>) => {
  const panState = boardPanRef.current;
  if (!panState || panState.pointerId !== event.pointerId) return;

  const deltaX = event.clientX - panState.startX;
  const deltaY = event.clientY - panState.startY;

  if (Math.hypot(deltaX, deltaY) > 4) {
    panState.moved = true;
    suppressBoardClickRef.current = true;
  }

  event.currentTarget.scrollLeft = panState.scrollLeft - deltaX;
  event.currentTarget.scrollTop = panState.scrollTop - deltaY;
};
```

## 휠·트랙패드 패닝

`overflow: auto` 스크롤 레이어는 wheel을 받으면 커서 아래에서 스크롤할 수 있는 가장 안쪽 요소부터 스크롤한다. 내용이 넘치는 카드 위에서는 카드만 스크롤되고 보드가 멈추므로, 스크롤 레이어에 non-passive wheel 리스너를 달아 직접 옮긴다.

```tsx
const handleWheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.defaultPrevented || isInsideActiveCard(event.target)) {
        return;
    }
    event.preventDefault();
    const delta = getWheelDelta(event, scrollElement);
    scrollElement.scrollLeft += delta.x;
    scrollElement.scrollTop += delta.y;
};

scrollElement.addEventListener("wheel", handleWheel, { passive: false });
```

- `ctrlKey` wheel은 트랙패드 핀치(Chrome·Edge·Firefox)라서 줌 훅에 넘긴다.
- 선택·편집 중인 카드 안에서는 카드 내용이 먼저 스크롤된다.
- Windows·Linux의 `Shift` + 마우스 휠은 세로 이동량만 오므로 가로 이동으로 바꾼다.

## 트랙패드 핀치 줌

| 브라우저 | 들어오는 이벤트 | 끝 판정 |
| --- | --- | --- |
| Chrome·Edge·Firefox | `ctrlKey: true` wheel (`deltaY < 0`이 확대) | wheel이 150ms 끊김 |
| Safari | `gesturestart` → `gesturechange`(`scale`) → `gestureend` | `gestureend` |

둘 다 `preventDefault()`로 브라우저 페이지 줌을 막고, 터치 핀치와 같은 경로(rAF마다 DOM 변환 → 끝날 때 줌 확정)로 커서 위치를 기준으로 확대한다. wheel 이동량은 `zoom × e^(-deltaY × 0.01)`로 누적해, 작은 이동이 1% 반올림에 묻히지 않게 한다.

Meldrift 적용 위치:

- `packages/ui/src/hooks/useBoardZoom.ts`
- `packages/ui/src/features/viewport/useBoardScroll.ts`
- `packages/ui/src/features/viewport/useBoardPinchZoom.ts`
- `packages/ui/src/features/viewport/wheel-delta.ts`
- `packages/ui/src/features/board/BoardClient.tsx`
