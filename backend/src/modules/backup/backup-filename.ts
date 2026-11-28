// Memo 백업 파일명 생성, Memo 제목은 가능한 한 유지하되 파일명에 사용할 수 없는 문자는 _로 대체

// 파일명 마지막에 Memo ObjectId를 붙이므로 제목이 동일한 Memo도 서로 다른 파일로 저장된다.

export function createMemoFilename(title: string, memoId: string): string {
    let safeTitle = title
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
        .trim()
        .replace(/[. ]+$/, "");

    // Windows 예약 파일명 처리
    if (/^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(safeTitle)) {
        safeTitle = `_${safeTitle}`;
    }

    // UTF-8 파일명 길이 제한
    let truncated = "";
    let bytes = 0;

    for (const character of safeTitle) {
        const characterBytes = Buffer.byteLength(character, "utf8");

        // 제목 부분을 최대 200 byte까지 사용
        if (bytes + characterBytes > 200) {
            break;
        }

        truncated += character;
        bytes += characterBytes;
    }

    safeTitle = truncated.replace(/[. ]+$/, "") || "memo";

    return `${safeTitle}_${memoId}.md`;
}
