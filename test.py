import requests

API_KEY = "k_Z5cjmMlOn5obyjznykPWJ3TPeJfexQf145"
EMAIL = "phongnguyend930cd9a@mailsac.com"

def get_real_content():
    headers = {"Mailsac-Key": API_KEY}
    
    # Bước 1: Lấy danh sách để tìm ID mới nhất
    list_url = f"https://mailsac.com/api/addresses/{EMAIL}/messages"
    res_list = requests.get(list_url, headers=headers)
    
    if res_list.status_code != 200 or not res_list.json():
        print("❌ Không tìm thấy thư nào!")
        return

    msg_id = res_list.json()[0]['_id']
    print(f"✅ Đang đọc nội dung cho ID: {msg_id}")

    # Bước 2: Sử dụng endpoint chuyên dụng để lấy TEXT thuần túy
    # Endpoint này của Mailsac sẽ bóc tách text từ HTML cho bạn
    text_url = f"https://mailsac.com/api/text/{EMAIL}/{msg_id}"
    
    res_text = requests.get(text_url, headers=headers)

    if res_text.status_code == 200:
        content = res_text.text # Lấy dạng text thô
        print("\n--- NỘI DUNG CHI TIẾT ---")
        print(content)
        
        # Kiểm tra xem có link xác nhận không
        if "https://" in content:
            print("\n🔗 Tìm thấy đường link xác nhận trong thư!")
    else:
        # Nếu lấy text không được, thử lấy Body tổng quát
        body_url = f"https://mailsac.com/api/addresses/{EMAIL}/messages/{msg_id}/body"
        res_body = requests.get(body_url, headers=headers)
        print("\n--- NỘI DUNG (BODY) ---")
        print(res_body.text)

if __name__ == "__main__":
    get_real_content()