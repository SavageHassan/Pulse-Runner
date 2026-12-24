// The iPhone app: a full-screen web view that serves the built game from inside the app.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <objc/runtime.h>

// Classes are looked up by name so that the link needs only the few symbols in build.sh
#define C(name) ((Class)objc_getClass(#name))
static NSString *const START = @"game://app/index.html";

/// The page cannot be opened as plain files: browsers refuse to load script modules that way.
@interface GameFiles : NSObject <WKURLSchemeHandler>
@end
@implementation GameFiles
- (void)webView:(WKWebView *)web startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *url = task.request.URL;
  NSString *root = [[C(NSBundle) mainBundle].resourcePath stringByAppendingPathComponent:@"www"].stringByStandardizingPath;
  NSString *file = [root stringByAppendingPathComponent:url.path].stringByStandardizingPath;
  NSData *data = [file hasPrefix:[root stringByAppendingString:@"/"]] ? [C(NSData) dataWithContentsOfFile:file options:NSDataReadingMappedIfSafe error:nil] : nil;
  NSDictionary *types = [C(NSDictionary) dictionaryWithObjectsAndKeys:@"text/html; charset=utf-8", @"html", @"text/javascript", @"js", @"text/css", @"css",
    @"application/json", @"json", @"image/webp", @"webp", @"image/png", @"png", @"image/jpeg", @"jpg", @"image/svg+xml", @"svg", @"application/wasm", @"wasm",
    @"audio/mpeg", @"mp3", @"audio/ogg", @"ogg", @"audio/mp4", @"m4a", @"font/woff2", @"woff2", nil];
  NSString *type = types[file.pathExtension.lowercaseString] ?: @"application/octet-stream";
  NSDictionary *headers = [C(NSDictionary) dictionaryWithObjectsAndKeys:type, @"Content-Type",
    [C(NSString) stringWithFormat:@"%lu", (unsigned long)data.length], @"Content-Length", nil];
  [task didReceiveResponse:[[C(NSHTTPURLResponse) alloc] initWithURL:url statusCode:data ? 200 : 404 HTTPVersion:@"HTTP/1.1" headerFields:headers]];
  [task didReceiveData:data ?: [C(NSData) data]];
  [task didFinish];
}
- (void)webView:(WKWebView *)web stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
@end

@interface GameViewController : UIViewController <WKNavigationDelegate>
@end
@implementation GameViewController
- (BOOL)prefersStatusBarHidden { return YES; }
// Swipes that begin at the edge of the screen belong to the game first
- (UIRectEdge)preferredScreenEdgesDeferringSystemGestures { return UIRectEdgeAll; }
- (void)start:(WKWebView *)web { [web loadRequest:[C(NSURLRequest) requestWithURL:[C(NSURL) URLWithString:START]]]; }
- (void)loadView {
  WKWebViewConfiguration *config = [C(WKWebViewConfiguration) new];
  [config setURLSchemeHandler:[GameFiles new] forURLScheme:@"game"];
  config.allowsInlineMediaPlayback = YES;
  config.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone;
  WKWebView *web = [[C(WKWebView) alloc] initWithFrame:(CGRect){{0, 0}, {0, 0}} configuration:config];
  web.navigationDelegate = self;
  web.opaque = NO;
  web.backgroundColor = [C(UIColor) colorWithRed:0.04 green:0.2 blue:0.22 alpha:1];
  web.scrollView.scrollEnabled = NO;
  web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
  self.view = web;
  [self start:web];
}
// iOS stops the page when the phone runs short of memory; start it again rather than show nothing
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)web { [self start:web]; }
@end

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation SceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
  self.window = [[C(UIWindow) alloc] initWithWindowScene:(UIWindowScene *)scene];
  self.window.rootViewController = [GameViewController new];
  [self.window makeKeyAndVisible];
  [C(UIApplication) sharedApplication].idleTimerDisabled = YES;
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation AppDelegate
@end

int main(int argc, char *argv[]) { @autoreleasepool { return UIApplicationMain(argc, argv, nil, @"AppDelegate"); } }
