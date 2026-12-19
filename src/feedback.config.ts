/**
 * 의견을 받을 구글 폼 (docs/feedback-form.md에 만드는 법이 있어요).
 *
 * action: 폼 주소의 끝 viewform을 formResponse로 바꾼 주소
 *   예) https://docs.google.com/forms/d/e/1FAIpQL.../formResponse
 * fields: 질문마다 붙은 칸 번호 (entry.숫자)
 *
 * action이 비어 있으면 "보내기" 대신 "복사하기"로 동작해요 (카톡 등으로 붙여 보내기).
 */
export const FEEDBACK_FORM = {
  action: '',
  fields: {
    /** 한 번 더 하고 싶어요? */
    again: '',
    /** 어디서 막히거나 헷갈렸어요? */
    stuck: '',
    /** 가장 좋았던 순간은? */
    best: '',
    /** 어떤 기기로 했어요? */
    device: '',
    /** 같이 보내는 기록 (자동) */
    info: '',
  },
};
